import { prisma } from "@/lib/prisma";
import { itemsWithFluidics, loadEngineData, loadFluidics, loadOwnTpbByAccount } from "@/lib/calc/service";
import { resolveAccountTpb } from "@/lib/calc/accountTpb";
import { accountNumberFromName, buildGot, reagentBillMonths, recentFromPeriod, type ActualForGot } from "./accountGiven";
import { computeEntitlement, type NetSummary } from "./entitlement";
import { loadRoomSplits } from "./roomSplit";
import { loadAlertThresholds } from "./alertSettings";
import { accountKpi, dominantValue, loadKpiContext } from "./segmentKpiContext";
import type { KpiVerdict } from "./segmentKpi";

/** One significantly over-quota product, as the Alerts view lists it. */
export type AlertItem = {
  materialNo: string;
  productName: string;
  expected: number;
  free: number;
  over: number;
  excessValue: number;
  ratio: number | null;
};

export type AccountAlert = {
  /** Item-level Over Quota: information, not an alert (reps legitimately swap one item for another). */
  count: number;
  /** Items over quota but within +1 per reagent bill (yellow). */
  warningCount: number;
  cost: number;
  items: AlertItem[];
  /** Bonus given vs Quota Bonus (information only since the segment KPI) and stand-alone FOC. */
  net: NetSummary;
  /** Account verdict: give-away cost / revenue against the segment target. */
  kpi: KpiVerdict;
  /** The alert: Act on the segment KPI (past the minimum cost), or stand-alone FOC past its threshold. */
  flagged: boolean;
};

/**
 * Cumulative over-quota alerts for every account in the import, scored the same
 * way as the per-account drilldown (full history, the account's own TPB where
 * it has one, the admin's alert thresholds), so the list and the drilldown can
 * never disagree. Keyed by the FocActual ship-to name.
 */
export async function computeAccountAlerts(
  actuals: (ActualForGot & { accountName: string; revenue?: number; team?: string | null })[],
  period: { year: number | null; product: string },
): Promise<Map<string, AccountAlert>> {
  const [{ assays, items, tpbInput: nationalTpb }, additionalItems, alert, own, accounts, fluidics] = await Promise.all([
    loadEngineData(),
    prisma.additionalFocItem.findMany({ where: { active: true }, select: { materialNo: true } }),
    loadAlertThresholds(),
    loadOwnTpbByAccount(),
    prisma.account.findMany({ select: { id: true, accountNumber: true } }),
    loadFluidics(),
  ]);
  const roomSplits = await loadRoomSplits();
  const additionalMats = new Set(additionalItems.map((i) => i.materialNo));
  const kpiCtx = await loadKpiContext(period.year, period.product, assays, items);
  const idByNumber = new Map(accounts.map((a) => [a.accountNumber, a.id]));

  // Stand-alone FOC is judged over the latest 12 months in the data; the quota stays cumulative.
  let latestIdx = -1;
  for (const r of actuals) if (r.year !== undefined && r.month !== undefined) latestIdx = Math.max(latestIdx, r.year * 12 + r.month);
  const recentFrom = latestIdx >= 0 ? recentFromPeriod({ year: Math.floor((latestIdx - 1) / 12), month: ((latestIdx - 1) % 12) + 1 }) : undefined;

  const byName = new Map<string, (typeof actuals)[number][]>();
  for (const r of actuals) {
    const list = byName.get(r.accountName) ?? [];
    list.push(r);
    byName.set(r.accountName, list);
  }

  const out = new Map<string, AccountAlert>();
  for (const [name, rows] of byName) {
    const no = accountNumberFromName(name);
    const ownTpb = no ? own.ownByAccount.get(idByNumber.get(no) ?? "") : undefined;
    const tpbInput = ownTpb ? resolveAccountTpb(nationalTpb, ownTpb, own.settings).input : nationalTpb;
    // Wash/lysis from this account's own run pattern, the same figures its drill-down and the Calculator use.
    const accountItems = itemsWithFluidics(items, fluidics, idByNumber.get(no ?? "") ?? null).items;
    const computed = computeEntitlement(buildGot(rows, recentFrom), assays, accountItems, additionalMats, tpbInput, alert, reagentBillMonths(rows), roomSplits.get(idByNumber.get(no ?? "") ?? "") ?? null);
    const { totals } = computed;
    const alertItems = computed.rows
      .filter((r) => r.significant)
      .map((r) => ({ materialNo: r.materialNo, productName: r.productName, expected: r.expected, free: r.free, over: r.over, excessValue: r.excessValue, ratio: r.ratio }))
      .sort((a, b) => b.excessValue - a.excessValue);
    const kpi = accountKpi(kpiCtx, { rows, entitlement: computed, team: dominantValue(rows.map((r) => r.team)), accountNumber: no });
    out.set(name, {
      count: totals.significantCount, warningCount: totals.warningCount, cost: totals.significantCost, items: alertItems,
      net: computed.net, kpi, flagged: kpi.flagged || computed.net.focFlagged,
    });
  }
  return out;
}
