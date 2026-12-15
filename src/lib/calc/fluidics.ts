import type { ItemLite } from "./types";

/**
 * Wash / lysis / specimen diluent allowance from the account's own run pattern (agreed with praditww 2026-12-15).
 *
 * The master's flat figures (6800 wash 1,400 mL per run, lysis and 5800 wash per test) only count the reagent a run
 * itself uses. Bulk reagent also goes on things that happen per day, per idle gap or per bottle, and these weigh
 * most at sites that run little (figures from RDK backgrounds 438393, 410273, 395838):
 *   - Prepare (Standby/idle > 6 h -> Ready): 6800 wash 104 / lysis 104 mL; 5800 wash 52 / lysis 104 mL
 *   - 5800 wash (~2 L) and diluent (~400 mL) reservoirs are drained when nothing refilled them for 5 days, and on a lot change
 *   - 6800 lot change: wash 850 + 104 mL, lysis 161 + 52 mL (counted once per instrument-month)
 *   - what a bottle cannot give: dead volume / residual (6800 wash 250, lysis 35; 5800 wash 400, lysis 100 mL) and
 *     the 84 mL 5800 lysis degas on every new bottle
 *
 * Checked against what was actually given Jan–Oct 2026 (eLP run timelines vs FocActual): the model lands within
 * ~0.9–1.2x of the median account, where the flat figures sit at 2–3.7x for small sites.
 *
 * How it reaches the engine: the account's history gives the total mL its runs + overheads took, divided by the
 * same driver units the Calculator counts (tests for TEST items, run x assay pairs for BATCH items). That per-unit
 * figure, scaled from usable to nominal pack volume, replaces the master `consumption` of the six items. The engine
 * itself is unchanged, and an account with too little history gets the national pooled figure.
 */

export type FluidicsSystem = "6800" | "5800";
export type FluidicsReagent = "wash" | "lysis" | "diluent";

export type FluidicsRule = {
  system: FluidicsSystem;
  reagent: FluidicsReagent;
  materialNo: string;
  /** How the Calculator counts this item: per test, or per run (run x assay pairs, like every BATCH item). */
  driver: "TEST" | "BATCH";
  /** Reagent a run itself uses: per sample (TEST) or per physical run (BATCH), mL. */
  perUnitMl: number;
  prepareMl: number;
  /** 5800 wash / diluent: reservoir contents (plus prime) thrown away when it goes invalid, mL. */
  drainMl: number;
  /** Lot change / new bottle cost, counted once per instrument-month with runs, mL. */
  lotChangeMlPerMonth: number;
  /** Nominal pack volume (the master pack size), mL. */
  packMl: number;
  /** What a pack actually gives after dead volume / residual / degas, mL. */
  usableMl: number;
};

export type FluidicsConfig = {
  rules: FluidicsRule[];
  /** Below this many physical runs on a system in the window, the account uses the national figure. */
  minRuns: number;
};

const WASH = "06997503190";
const LYSIS = "06997538190";
const DILUENT = "06997511190";

export const DEFAULT_FLUIDICS: FluidicsConfig = {
  minRuns: 20,
  rules: [
    // Lot changes are not counted from data (praditww, 2026-12-15: too hard to keep up). 6800/8800 takes one lot change /
    // new bottle per instrument-month (Snowflake lot numbers, Oct-Nov 2026, put it at 0.5-0.9 a month); the 5800 reservoir
    // drained on a lot change is left out. An admin can add a figure under "Lot change / month".
    // 6800/8800 SW 2.0: 1,304 mL per run (96 tests), no reservoir dwell; lot change 850 mL reservoir refill + 104 prime;
    // 4,200 mL pack less 250 mL dead volume.
    { system: "6800", reagent: "wash", materialNo: WASH, driver: "BATCH", perUnitMl: 1304, prepareMl: 104, drainMl: 0, lotChangeMlPerMonth: 954, packMl: 4200, usableMl: 3950 },
    // 6800/8800 lysis: ~200 mL per run whatever the test count; new bottle 161 degas + 52 prime; 4 x 875 mL less 35 each.
    { system: "6800", reagent: "lysis", materialNo: LYSIS, driver: "BATCH", perUnitMl: 200, prepareMl: 104, drainMl: 0, lotChangeMlPerMonth: 213, packMl: 3500, usableMl: 3360 },
    // 6800/8800 specimen diluent: the master's per-test rate (one box per 1,152 tests) kept as it is, plus what it left
    // out: 104 mL per Prepare and 161 mL degas on a new bottle (V2); 4 x 875 mL less ~160 mL dead volume each (V2 130-190).
    { system: "6800", reagent: "diluent", materialNo: DILUENT, driver: "TEST", perUnitMl: 2860 / 1152, prepareMl: 104, drainMl: 0, lotChangeMlPerMonth: 161, packMl: 3500, usableMl: 2860 },
    // 5800 wash: 15 mL per test (the master figure); 2 L reservoir drained after 5 days without a run; 400 mL residual.
    { system: "5800", reagent: "wash", materialNo: WASH, driver: "TEST", perUnitMl: 15, prepareMl: 52, drainMl: 2000, lotChangeMlPerMonth: 0, packMl: 4200, usableMl: 3800 },
    // 5800 lysis: ~100 mL per 24 samples; 4 x 875 mL bottles less 100 mL residual and 84 mL degas each.
    { system: "5800", reagent: "lysis", materialNo: LYSIS, driver: "TEST", perUnitMl: 100 / 24, prepareMl: 104, drainMl: 0, lotChangeMlPerMonth: 0, packMl: 3500, usableMl: 2764 },
    // 5800 specimen diluent: the master's per-test rate kept as it is, plus what it left out: the ~400 mL diluent reservoir
    // follows the wash reservoir's rules (RDK 410273): drained after 5 days without a run (~440 mL with the prime); 52 mL
    // per Prepare. 4 x 875 mL less ~100 mL residual each = 3,100 mL usable.
    { system: "5800", reagent: "diluent", materialNo: DILUENT, driver: "TEST", perUnitMl: 3100 / 1152, prepareMl: 52, drainMl: 440, lotChangeMlPerMonth: 0, packMl: 3500, usableMl: 3100 },
  ],
};

/** Run pattern of one system at one account (or nationally) over the window. */
export type RunHistory = {
  /** Physical runs. */
  runs: number;
  /** Samples of the assays the app knows (the Calculator's tests). */
  samples: number;
  /** Run x assay pairs: what a BATCH item's run count is in the Calculator. */
  pairs: number;
  runDays: number;
  prepares: number;
  drains: number;
  /** Instrument-months with at least one run. */
  instrumentMonths: number;
  months: number;
};

export const emptyHistory = (): RunHistory => ({ runs: 0, samples: 0, pairs: 0, runDays: 0, prepares: 0, drains: 0, instrumentMonths: 0, months: 0 });

export function addHistory(a: RunHistory, b: RunHistory): RunHistory {
  return {
    runs: a.runs + b.runs, samples: a.samples + b.samples, pairs: a.pairs + b.pairs, runDays: a.runDays + b.runDays,
    prepares: a.prepares + b.prepares, drains: a.drains + b.drains, instrumentMonths: a.instrumentMonths + b.instrumentMonths,
    months: Math.max(a.months, b.months),
  };
}

export type RunMonthLite = {
  instrumentId: string;
  month: string;
  runs: number;
  pairs: number;
  samples: number;
  runDays: number;
  prepares: number;
  drains: number;
  firstRunAt: Date;
  lastRunAt: Date;
};

const PREPARE_GAP_MS = 6 * 3600_000;
const DRAIN_GAP_MS = 5 * 86_400_000;

/**
 * One instrument's months in the window -> its RunHistory, adding the gap before each month's first run (stored
 * counts leave it out). `before` is the instrument's last stored month before the window, if any: without it the
 * window's first gap is unknown and not counted.
 */
export function instrumentHistory(months: RunMonthLite[], before: RunMonthLite | null, windowMonths: number): RunHistory {
  const list = [...months].sort((a, b) => a.month.localeCompare(b.month));
  const h = emptyHistory();
  let prevLast = before?.lastRunAt ?? null;
  for (const m of list) {
    h.runs += m.runs;
    h.pairs += m.pairs;
    h.samples += m.samples;
    h.runDays += m.runDays;
    h.prepares += m.prepares;
    h.drains += m.drains;
    if (m.runs > 0) h.instrumentMonths++;
    if (prevLast) {
      const gap = m.firstRunAt.getTime() - prevLast.getTime();
      if (gap > PREPARE_GAP_MS) h.prepares++;
      if (gap > DRAIN_GAP_MS) h.drains++;
    } else {
      h.prepares++; // the first run we see started from Standby
    }
    prevLast = m.lastRunAt;
  }
  h.months = windowMonths;
  return h;
}

/** Where a figure came from, for the Calculator and the account drill-down. */
export type FluidicsBasis = {
  system: FluidicsSystem;
  reagent: FluidicsReagent;
  materialNo: string;
  source: "account" | "national";
  /** mL per driver unit before the pack/usable scaling. */
  mlPerUnit: number;
  /** The master consumption it replaces, and the one used. */
  master: number;
  used: number;
  /** Share of the reagent that goes on Prepare / drains / lot changes rather than on runs. */
  overheadShare: number;
  perMonth: { runDays: number; prepares: number; drains: number; runs: number };
};

/**
 * The per-driver-unit consumption (in master pack units' mL, i.e. comparable with MasterItem.consumption) for one
 * rule and one history; null when the history has no driver units.
 */
export function consumptionFor(rule: FluidicsRule, h: RunHistory): { used: number; mlPerUnit: number; overheadShare: number } | null {
  const units = rule.driver === "TEST" ? h.samples : h.pairs;
  if (units <= 0 || h.runs <= 0) return null;
  const runMl = rule.driver === "TEST" ? rule.perUnitMl * h.samples : rule.perUnitMl * h.runs;
  const overheadMl = rule.prepareMl * h.prepares + rule.drainMl * h.drains + rule.lotChangeMlPerMonth * h.instrumentMonths;
  const mlPerUnit = (runMl + overheadMl) / units;
  return { used: (mlPerUnit * rule.packMl) / rule.usableMl, mlPerUnit, overheadShare: overheadMl / (runMl + overheadMl) };
}

/**
 * The engine's items with the wash/lysis rows set from the run pattern: the account's own history per system when
 * it has enough runs, else the national pool. Overwrites (never compounds), so calling it on already-adjusted items
 * is safe. Rows with no usable history keep the master figure.
 */
export function applyFluidics(
  items: ItemLite[],
  config: FluidicsConfig,
  national: Partial<Record<FluidicsSystem, RunHistory>>,
  own: Partial<Record<FluidicsSystem, RunHistory>> | null,
): { items: ItemLite[]; basis: FluidicsBasis[] } {
  const basis: FluidicsBasis[] = [];
  const next = items.map((item) => {
    const rule = config.rules.find((r) => r.system === item.system && r.materialNo === item.materialNo);
    if (!rule) return item;
    const ownH = own?.[rule.system];
    const useOwn = !!ownH && ownH.runs >= config.minRuns;
    const h = useOwn ? ownH! : national[rule.system];
    const c = h ? consumptionFor(rule, h) : null;
    if (!h || !c) return item;
    // `c.used` is per pack mL; the engine packs by packSize x coverage (mL for wash/lysis, 288-test sets for diluent).
    const packUnits = item.packSize * item.coverage;
    const used = (c.used * packUnits) / rule.packMl;
    const perMonth = (n: number) => Math.round((n / Math.max(1, h.instrumentMonths)) * 10) / 10;
    basis.push({
      system: rule.system, reagent: rule.reagent, materialNo: rule.materialNo,
      source: useOwn ? "account" : "national",
      mlPerUnit: Math.round(c.mlPerUnit * 10) / 10,
      master: item.consumption,
      used: Math.round(used * 1000) / 1000,
      overheadShare: Math.round(c.overheadShare * 1000) / 1000,
      // Per instrument-month, so a national pool reads like one instrument.
      perMonth: { runDays: perMonth(h.runDays), prepares: perMonth(h.prepares), drains: perMonth(h.drains), runs: perMonth(h.runs) },
    });
    return {
      ...item,
      driver: rule.driver,
      consumption: used,
      unitText: packUnits !== rule.packMl ? item.unitText : rule.driver === "BATCH" ? "ML per batch" : "ML per test",
    };
  });
  return { items: next, basis };
}

/** Admin-saved config, validated against the defaults' shape; anything off falls back to the default rule. */
export function resolveFluidicsConfig(saved: unknown): FluidicsConfig {
  const s = (saved ?? {}) as Partial<FluidicsConfig>;
  const num = (v: unknown, d: number, min = 0) => (typeof v === "number" && Number.isFinite(v) && v >= min ? v : d);
  const rules = DEFAULT_FLUIDICS.rules.map((d) => {
    const r = Array.isArray(s.rules) ? s.rules.find((x) => x && x.system === d.system && x.reagent === d.reagent) : undefined;
    if (!r) return d;
    const packMl = num(r.packMl, d.packMl, 1);
    return {
      ...d,
      perUnitMl: num(r.perUnitMl, d.perUnitMl),
      prepareMl: num(r.prepareMl, d.prepareMl),
      drainMl: num(r.drainMl, d.drainMl),
      lotChangeMlPerMonth: num(r.lotChangeMlPerMonth, d.lotChangeMlPerMonth),
      packMl,
      usableMl: Math.min(packMl, num(r.usableMl, d.usableMl, 1)),
    };
  });
  return { rules, minRuns: Math.round(num(s.minRuns, DEFAULT_FLUIDICS.minRuns, 1)) };
}
