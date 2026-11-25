import type { NetSummary } from "./entitlement";
import { KPI_STATUS_LABEL, type KpiStatus, type KpiVerdict } from "./segmentKpi";

/** The bits of an Accounts-list row the KPI and FOC-only columns read. */
export type QuotaRowLike = {
  net: NetSummary | null;
  kpi: KpiVerdict | null;
  flagged: boolean;
  overCount: number;
  warnCount?: number;
  /** Annual-quota Products: items with a quota, how many are over it, units above (null = formula Product). */
  annual?: { itemsWithQuota: number; itemsOver: number; excessUnits: number } | null;
};

/** 1234567 -> "1.2M", 48200 -> "48.2K", 900 -> "900" (THB, for small print). */
export function compactThb(n: number): string {
  const v = Math.round(n);
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (a >= 10_000) return `${(v / 1_000).toFixed(a >= 100_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return v.toLocaleString("en-US");
}

/** "+54.3%" / "-12%"; "no entitlement" when the account has none to divide by. */
export const formatOverPct = (pct: number | null): string =>
  pct === null ? "no entitlement" : `${pct > 0 ? "+" : ""}${Number.isInteger(pct) ? pct : pct.toFixed(1)}%`;

/** Items over quota, split by how far: red = more than +1 per reagent bill, yellow = within it. */
export function itemsLine(red: number, yellow: number): string | null {
  if (red + yellow === 0) return null;
  const parts = [red > 0 && `${red} red`, yellow > 0 && `${yellow} yellow`].filter(Boolean);
  return `Items over quota: ${parts.join(" · ")}`;
}

const pct1 = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/** What the KPI column shows: null when the account has no verdict at all (alerts not computed). */
export function kpiSummary(k: KpiVerdict | null): { status: KpiStatus; label: string; line: string | null; split: string | null } | null {
  if (!k) return null;
  const line =
    k.status === "none" ? null : k.costPct === null || k.targetPct === null ? null : `${pct1(k.costPct)} vs ${pct1(k.targetPct)} target`;
  // Crumbs under 1,000 THB are left out of the split line.
  const parts = [k.aboveFormula >= 1000 && `Over Quota ${compactThb(k.aboveFormula)}`, k.lowVolume >= 1000 && `Low volume ${compactThb(k.lowVolume)}`].filter(Boolean);
  // "none" also covers revenue with no target and no formula allowance to measure it by; don't call that "no revenue".
  const label = k.status === "none" && k.revenue > 0 ? "No target" : KPI_STATUS_LABEL[k.status];
  return { status: k.status, label, line, split: k.status === "watch" || k.status === "act" ? parts.join(" · ") || null : null };
}

/** Badge tone per status. */
export const KPI_TONE: Record<KpiStatus, "positive" | "warning" | "negative" | "neutral"> = {
  on: "positive", watch: "warning", act: "negative", none: "neutral", excluded: "neutral",
};

/**
 * Sort key of the KPI column (descending = the default list order): flagged accounts first (KPI Priority or
 * FOC with no sale over its limit, the same set the "Priority or Over limit only" filter keeps), then by how
 * far above target (given / target cost). Accounts without a rating ("No segment target", no revenue or no
 * target) sort last unless they are flagged. The ratio is capped so it can never outrank the flag.
 */
export function quotaSortValue(r: Pick<QuotaRowLike, "kpi" | "flagged" | "annual">): number {
  if (r.annual) return annualSortValue(r.annual);
  const flag = r.flagged ? 1e12 : 0;
  const k = r.kpi;
  if (!k || k.ratio === null || k.status === "excluded" || k.status === "none") return r.flagged ? flag : -1e15;
  return flag + Math.min(k.ratio, 1e5) * 1e6 + Math.min(k.aboveFormula, 1e11) / 1e6;
}

type AnnualCounts = { itemsWithQuota: number; itemsOver: number; excessUnits: number };

/** Annual-quota Products: most items over quota first, then the units above. */
export const annualSortValue = (a: AnnualCounts): number => a.itemsOver * 1e12 + a.excessUnits;

/** "2 of 14 items over quota"; null when the account has no item with a quota. */
export function annualQuotaLine(a: AnnualCounts): string | null {
  return a.itemsWithQuota > 0 ? `${a.itemsOver} of ${a.itemsWithQuota} item${a.itemsWithQuota === 1 ? "" : "s"} over quota` : null;
}

/** The drawer's strip for an annual-quota Product, from the matrix API's `yearQuota` (items with a quota only). */
export function annualYearSummary(yq: Record<string, { quota: number; free: number; significant: boolean }>): AnnualCounts {
  let itemsWithQuota = 0, itemsOver = 0, excessUnits = 0;
  for (const v of Object.values(yq)) {
    if (v.quota <= 0) continue;
    itemsWithQuota++;
    if (v.significant) {
      itemsOver++;
      excessUnits += Math.max(0, v.free - v.quota);
    }
  }
  return { itemsWithQuota, itemsOver, excessUnits };
}

/** Title-case a Tableau Product name: "MOLECULAR LAB" -> "Molecular Lab". */
export const productLabel = (p: string): string => p.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
