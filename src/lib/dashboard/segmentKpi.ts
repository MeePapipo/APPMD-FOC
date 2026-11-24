/**
 * Account verdict = segment KPI (agreed 2026-11-25, deck slide 13). Replaces the "Actual Bonus vs
 * Quota Bonus" net rule as the account-level verdict. Three layers:
 *
 * 1. Status: give-away cost (FOC + Bonus, at Tableau cost) / main-reagent revenue, against the
 *    revenue-weighted target of the account's segments: On target / Watch (up to `warnMultiple` x) / Act.
 * 2. Cause: the part above target, split into Low volume (the formula itself already gives more than
 *    the segment target: small batches) and Above formula (given beyond what the formula allows).
 * 3. Detail: the item table (unchanged).
 *
 * Pure: the loader (`segmentKpiContext.ts`) fetches targets, national unit costs and months loaded.
 */
import type { AssayLite, ItemLite } from "@/lib/calc/types";
import type { EntitlementRow } from "./entitlement";

export type SegmentGroup = "MPX" | "Virology" | "HPV" | "HPV 4800" | "Onco 4800" | "Other";
export type SegmentSystem = "6800" | "5800" | "4800";

export type SegmentTargetDef = {
  key: string;
  label: string;
  group: string;
  /** 6800 (covers 8800) | 5800 | 4800 | any */
  system: string;
  /** Exact FocActual.team this row is limited to; null = any team. */
  team: string | null;
  /** Annual segment revenue band: min inclusive, max exclusive. */
  minRevYr: number | null;
  maxRevYr: number | null;
  /** null = case by case: no target, the formula allowance is the yardstick. */
  targetPct: number | null;
  sort: number;
  active: boolean;
};

/** The targets agreed on 2026-11-25; the migration seeds the same rows. */
export const DEFAULT_SEGMENT_TARGETS: SegmentTargetDef[] = [
  { key: "mpx_trc", label: "MPX — Thai Red Cross", group: "MPX", system: "any", team: "TH - ThaiRedCross", minRevYr: null, maxRevYr: null, targetPct: 26, sort: 10, active: true },
  { key: "mpx_hosp", label: "MPX — hospital blood banks", group: "MPX", system: "any", team: null, minRevYr: null, maxRevYr: null, targetPct: 11, sort: 20, active: true },
  { key: "vir_6800", label: "Virology 6800/8800", group: "Virology", system: "6800", team: null, minRevYr: null, maxRevYr: null, targetPct: 12, sort: 30, active: true },
  { key: "vir_5800", label: "Virology 5800", group: "Virology", system: "5800", team: null, minRevYr: null, maxRevYr: null, targetPct: 13, sort: 40, active: true },
  { key: "hpv_6800_hi", label: "HPV 6800/8800 ≥ 2 M/yr", group: "HPV", system: "6800", team: null, minRevYr: 2_000_000, maxRevYr: null, targetPct: 10, sort: 50, active: true },
  { key: "hpv_6800_mid", label: "HPV 6800/8800 0.5–2 M/yr", group: "HPV", system: "6800", team: null, minRevYr: 500_000, maxRevYr: 2_000_000, targetPct: 22, sort: 60, active: true },
  { key: "hpv_6800_lo", label: "HPV 6800/8800 < 0.5 M/yr", group: "HPV", system: "6800", team: null, minRevYr: null, maxRevYr: 500_000, targetPct: 35, sort: 70, active: true },
  { key: "hpv_5800_hi", label: "HPV 5800 ≥ 0.5 M/yr", group: "HPV", system: "5800", team: null, minRevYr: 500_000, maxRevYr: null, targetPct: 23, sort: 80, active: true },
  { key: "hpv_5800_lo", label: "HPV 5800 < 0.5 M/yr", group: "HPV", system: "5800", team: null, minRevYr: null, maxRevYr: 500_000, targetPct: null, sort: 90, active: true },
  { key: "hpv_4800", label: "HPV 4800", group: "HPV 4800", system: "4800", team: null, minRevYr: null, maxRevYr: null, targetPct: 24, sort: 100, active: true },
  { key: "onco_4800", label: "Oncology 4800", group: "Onco 4800", system: "4800", team: null, minRevYr: null, maxRevYr: null, targetPct: 10, sort: 110, active: true },
];

const VIROLOGY = new Set(["HIVQ", "HIVQ_PSC", "HIVQL", "HIVQL_DBS", "HBV", "HCV", "CMV", "EBV", "BKV", "HEV", "HBVRNA", "HDV", "HBV4800", "HCV4800", "CMV4800"]);

/** Assay code -> segment group (same mapping the deck used). */
export function groupOf(code: string): SegmentGroup {
  if (code === "MPX") return "MPX";
  if (code.startsWith("HPV4800")) return "HPV 4800";
  if (code.startsWith("HPV")) return "HPV";
  if (/EGFR|KRAS|BRAF|PIK3CA/.test(code)) return "Onco 4800";
  if (VIROLOGY.has(code)) return "Virology";
  return "Other";
}

/** detectPlatform's answer -> the system a 6800/5800-shared reagent kit is counted on. "both"/"unknown" count as 6800. */
export const batchSystemOf = (platform: string): "6800" | "5800" => (platform.startsWith("5800") ? "5800" : "6800");

export type SegmentRevenue = {
  /** SegmentTarget key, or `${group}|${system}` when no row matches. */
  key: string;
  label: string;
  group: SegmentGroup;
  system: SegmentSystem;
  /** Main-reagent revenue in the period (credit notes included). */
  revenue: number;
  revenueYr: number;
  targetPct: number | null;
};

export type ClassifyInput = {
  /** materialNo -> main-reagent revenue in the period (negatives = credit notes, kept). */
  revenueByMaterial: Map<string, number>;
  assays: AssayLite[];
  /** detectPlatform(...).platform */
  platform: string;
  team: string | null;
  /** 12 / months loaded in the period. */
  annualFactor: number;
  targets: SegmentTargetDef[];
};

/**
 * The account's main-reagent revenue split by segment, each with its target. A reagent material is
 * counted on its cobas 4800 assay when it has one, else on the account's 6800/5800 system. Revenue on
 * materials that are not a main reagent in the master (collection media, 4800 sample prep, LightCycler)
 * is not part of the KPI's revenue.
 */
export function classifySegments({ revenueByMaterial, assays, platform, team, annualFactor, targets }: ClassifyInput): SegmentRevenue[] {
  const sys = batchSystemOf(platform);
  const byMat = new Map<string, AssayLite[]>();
  for (const a of assays) {
    const l = byMat.get(a.materialNo) ?? [];
    l.push(a);
    byMat.set(a.materialNo, l);
  }
  const rev = new Map<string, { group: SegmentGroup; system: SegmentSystem; revenue: number }>();
  for (const [mat, value] of revenueByMaterial) {
    if (value === 0) continue;
    const cands = byMat.get(mat);
    if (!cands?.length) continue;
    const assay = cands.find((a) => a.system === "4800") ?? cands.find((a) => a.system === sys) ?? cands[0];
    const system = (assay.system === "4800" ? "4800" : assay.system === "5800" ? "5800" : "6800") as SegmentSystem;
    const group = groupOf(assay.code);
    const k = `${group}|${system}`;
    const cur = rev.get(k) ?? { group, system, revenue: 0 };
    cur.revenue += value;
    rev.set(k, cur);
  }
  const active = targets.filter((t) => t.active).sort((a, b) => a.sort - b.sort);
  const out: SegmentRevenue[] = [];
  for (const [k, s] of rev) {
    const revenueYr = s.revenue * annualFactor;
    const match = s.group === "Other" ? undefined : active.find(
      (t) =>
        t.group === s.group &&
        (t.system === "any" || t.system === s.system) &&
        (t.team === null || t.team === team) &&
        (t.minRevYr === null || revenueYr >= t.minRevYr) &&
        (t.maxRevYr === null || revenueYr < t.maxRevYr),
    );
    out.push({
      key: match?.key ?? k,
      label: match?.label ?? (s.group === "Other" ? "Other assays" : `${s.group} ${s.system}`),
      group: s.group,
      system: s.system,
      revenue: s.revenue,
      revenueYr,
      targetPct: match?.targetPct ?? null,
    });
  }
  return out.sort((a, b) => b.revenue - a.revenue);
}

/** Unit cost per material: the national average Tableau cost of what was given, else 72% of the master price. */
export type UnitCostOf = (materialNo: string) => number;

export function makeUnitCost(national: Map<string, { cost: number; qty: number }>, items: ItemLite[]): UnitCostOf {
  const price = new Map<string, number>();
  for (const i of items) if (!price.has(i.materialNo) && i.price) price.set(i.materialNo, i.price);
  return (mat) => {
    const n = national.get(mat);
    return n && n.qty >= 3 ? n.cost / n.qty : (price.get(mat) ?? 0) * 0.72;
  };
}

/** What the formula allows, at cost: every non-optional item with a quota, expected x unit cost. */
export function allowanceCostOf(rows: EntitlementRow[], unitCost: UnitCostOf): number {
  let s = 0;
  for (const r of rows) if ((r.bucket === "over" || r.bucket === "within") && !r.optional) s += r.expected * unitCost(r.materialNo);
  return s;
}

export type KpiStatus = "on" | "watch" | "act" | "none" | "excluded";

export type KpiVerdict = {
  status: KpiStatus;
  /** Main-reagent revenue in the period. */
  revenue: number;
  givenCost: number;
  /** Formula allowance at cost (collection kits / optional items left out). */
  allowanceCost: number;
  /** Σ target% x segment revenue; segments without a target count their share of the allowance. */
  targetCost: number;
  /** givenCost / revenue, %; null without revenue. */
  costPct: number | null;
  /** targetCost / revenue, %: the account's blended target. */
  targetPct: number | null;
  /** givenCost / targetCost; null when there is no target cost. */
  ratio: number | null;
  excess: number;
  lowVolume: number;
  aboveFormula: number;
  /** Act and the annualised give-away reaches the minimum cost. */
  flagged: boolean;
  segments: SegmentRevenue[];
};

export type KpiVerdictInput = {
  segments: SegmentRevenue[];
  givenCost: number;
  allowanceCost: number;
  warnMultiple: number;
  /** Annualised give-away cost from which an Act account is flagged. */
  minCostYr: number;
  annualFactor: number;
  excluded?: boolean;
};

const r0 = (n: number) => Math.round(n);
const r1 = (n: number) => Math.round(n * 10) / 10;

export function kpiVerdict({ segments, givenCost, allowanceCost, warnMultiple, minCostYr, annualFactor, excluded = false }: KpiVerdictInput): KpiVerdict {
  const revenue = segments.reduce((s, x) => s + x.revenue, 0);
  // Segments without a target take their revenue share of the allowance, so they neither raise nor lower the verdict.
  const positive = segments.reduce((s, x) => s + Math.max(0, x.revenue), 0);
  let targetCost = 0;
  for (const s of segments) {
    if (s.targetPct !== null && !excluded) targetCost += (s.targetPct / 100) * s.revenue;
    else if (positive > 0) targetCost += allowanceCost * (Math.max(0, s.revenue) / positive);
  }
  const excess = givenCost - targetCost;
  const lowVolume = excess > 0 ? Math.min(Math.max(0, allowanceCost - targetCost), excess) : 0;
  const aboveFormula = Math.max(0, excess - lowVolume);
  const ratio = targetCost > 0 ? givenCost / targetCost : null;
  let status: KpiStatus;
  if (excluded) status = "excluded";
  else if (revenue <= 0 || ratio === null) status = "none";
  else if (ratio <= 1) status = "on";
  else if (ratio <= warnMultiple) status = "watch";
  else status = "act";
  return {
    status,
    revenue: r0(revenue),
    givenCost: r0(givenCost),
    allowanceCost: r0(allowanceCost),
    targetCost: r0(targetCost),
    costPct: revenue > 0 ? r1((givenCost / revenue) * 100) : null,
    targetPct: revenue > 0 ? r1((targetCost / revenue) * 100) : null,
    ratio: ratio === null ? null : Math.round(ratio * 100) / 100,
    excess: r0(excess),
    lowVolume: r0(lowVolume),
    aboveFormula: r0(aboveFormula),
    flagged: status === "act" && givenCost * annualFactor >= minCostYr,
    segments,
  };
}

/** Main-reagent revenue per material from FocActual-like rows (credit notes included). */
export function revenueByMaterial(rows: { materialNo: string; revenue?: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) if (r.revenue) m.set(r.materialNo, (m.get(r.materialNo) ?? 0) + r.revenue);
  return m;
}

export const KPI_STATUS_LABEL: Record<KpiStatus, string> = {
  on: "On target",
  watch: "Watch",
  act: "Act",
  none: "No reagent revenue",
  excluded: "No segment target",
};
