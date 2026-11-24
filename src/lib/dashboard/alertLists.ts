import type { AccountAlert, AlertItem } from "./accountAlerts";
import type { AnnualItem, AnnualSummary } from "./annualQuota";

/** An account rated Act on the segment KPI, as the Alerts view lists it. */
export type ActAccount = {
  accountName: string;
  team: string | null;
  revenue: number;
  givenCost: number;
  costPct: number | null;
  targetPct: number | null;
  aboveFormula: number;
  lowVolume: number;
  /** Past the minimum annual give-away cost in Settings. */
  flagged: boolean;
  /** Up to three items over quota driving the cost, biggest first (information). */
  topItems: AlertItem[];
};

export type StandaloneFocAccount = { accountName: string; team: string | null; cost: number };

type Scored = { accountName: string };

/** Accounts rated Act (more than the warning multiple of their segment target), biggest Above formula first. */
export function actAccounts(rows: Scored[], alerts: Map<string, AccountAlert>, teamOf: (name: string) => string | null): ActAccount[] {
  const out: ActAccount[] = [];
  for (const r of rows) {
    const a = alerts.get(r.accountName);
    if (a?.kpi.status !== "act") continue;
    const k = a.kpi;
    out.push({
      accountName: r.accountName,
      team: teamOf(r.accountName),
      revenue: k.revenue,
      givenCost: k.givenCost,
      costPct: k.costPct,
      targetPct: k.targetPct,
      aboveFormula: k.aboveFormula,
      lowVolume: k.lowVolume,
      flagged: k.flagged,
      topItems: [...a.items].sort((x, y) => y.excessValue - x.excessValue).slice(0, 3),
    });
  }
  return out.sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.aboveFormula - a.aboveFormula || b.lowVolume - a.lowVolume || a.accountName.localeCompare(b.accountName));
}

/** Accounts whose stand-alone FOC is past its threshold, biggest cost first. */
export function standaloneFocAccounts(rows: Scored[], alerts: Map<string, AccountAlert>, teamOf: (name: string) => string | null): StandaloneFocAccount[] {
  const out: StandaloneFocAccount[] = [];
  for (const r of rows) {
    const a = alerts.get(r.accountName);
    if (a?.net.focFlagged) out.push({ accountName: r.accountName, team: teamOf(r.accountName), cost: a.net.focStandaloneCost });
  }
  return out.sort((a, b) => b.cost - a.cost || a.accountName.localeCompare(b.accountName));
}

export type AnnualOverAccount = {
  accountName: string;
  team: string | null;
  itemsWithQuota: number;
  itemsOver: number;
  excessUnits: number;
  /** Up to three items furthest over their annual quota. */
  topItems: AnnualItem[];
};

/** Annual-quota Products: accounts with items over their yearly quota, most excess units first. */
export function annualOverAccounts(
  rows: Scored[],
  annual: Map<string, AnnualSummary & { items: AnnualItem[] }>,
  teamOf: (name: string) => string | null,
): AnnualOverAccount[] {
  const out: AnnualOverAccount[] = [];
  for (const r of rows) {
    const a = annual.get(r.accountName);
    if (!a || a.itemsOver === 0) continue;
    out.push({
      accountName: r.accountName,
      team: teamOf(r.accountName),
      itemsWithQuota: a.itemsWithQuota,
      itemsOver: a.itemsOver,
      excessUnits: a.excessUnits,
      topItems: a.items.filter((i) => i.over).sort((x, y) => y.diff - x.diff).slice(0, 3),
    });
  }
  return out.sort((a, b) => b.excessUnits - a.excessUnits || b.itemsOver - a.itemsOver || a.accountName.localeCompare(b.accountName));
}
