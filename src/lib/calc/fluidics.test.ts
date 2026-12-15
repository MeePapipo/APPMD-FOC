import { describe, expect, it } from "vitest";
import { applyFluidics, consumptionFor, DEFAULT_FLUIDICS, emptyHistory, instrumentHistory, resolveFluidicsConfig, type RunHistory, type RunMonthLite } from "./fluidics";
import type { ItemLite } from "./types";

const rule = (system: "6800" | "5800", reagent: "wash" | "lysis" | "diluent") => DEFAULT_FLUIDICS.rules.find((r) => r.system === system && r.reagent === reagent)!;
const hist = (h: Partial<RunHistory>): RunHistory => ({ ...emptyHistory(), months: 1, instrumentMonths: 1, ...h });
const month = (m: string, first: string, last: string, extra: Partial<RunMonthLite> = {}): RunMonthLite => ({
  instrumentId: "i", month: m, runs: 10, pairs: 12, samples: 100, runDays: 4, prepares: 3, drains: 1,
  firstRunAt: new Date(first), lastRunAt: new Date(last), ...extra,
});
const item = (system: "6800" | "5800", materialNo: string, driver: "TEST" | "BATCH", consumption: number, packSize: number): ItemLite => ({
  system, materialNo, description: "x", driver, appliesTo: null, consumption, coverage: 1, packSize, price: 1, onDemand: false, optional: false,
} as ItemLite);

describe("consumptionFor", () => {
  it("5800 wash: per-test reagent plus Prepare and reservoir drains, scaled to the usable volume", () => {
    // 100 tests x 15 = 1,500; 4 Prepare x 52 = 208; 2 drains x 2,000 = 4,000 -> 5,708 mL / 100 tests = 57.08 mL per test
    const c = consumptionFor(rule("5800", "wash"), hist({ runs: 8, samples: 100, pairs: 8, prepares: 4, drains: 2 }))!;
    expect(c.mlPerUnit).toBeCloseTo(57.08, 2);
    expect(c.used).toBeCloseTo((57.08 * 4200) / 3800, 2);
    expect(c.overheadShare).toBeCloseTo(4208 / 5708, 3);
  });

  it("6800 wash: per physical run, counted per run x assay pair like a BATCH item, with a monthly lot change", () => {
    // 10 runs x 1,304 = 13,040; 5 Prepare x 104 = 520; 1 instrument-month x 954 -> 14,514 mL over 12 pairs
    const c = consumptionFor(rule("6800", "wash"), hist({ runs: 10, pairs: 12, samples: 700, prepares: 5, drains: 3 }))!;
    expect(c.mlPerUnit).toBeCloseTo(14514 / 12, 6);
    expect(c.used).toBeCloseTo(((14514 / 12) * 4200) / 3950, 6);
  });

  it("is null without driver units", () => {
    expect(consumptionFor(rule("5800", "lysis"), hist({ runs: 3, samples: 0 }))).toBeNull();
  });
});

describe("instrumentHistory", () => {
  it("adds the gap before each month's first run from the previous month", () => {
    const before = month("2026-08", "2026-08-01T08:00:00Z", "2026-08-20T08:00:00Z");
    const h = instrumentHistory([
      month("2026-09", "2026-09-02T08:00:00Z", "2026-09-29T08:00:00Z"), // 13 days after 20 Aug: +1 Prepare, +1 drain
      month("2026-10", "2026-09-30T20:00:00Z", "2026-10-30T08:00:00Z"), // 36 h after 29 Sep: +1 Prepare only
    ], before, 2);
    expect(h).toMatchObject({ runs: 20, pairs: 24, samples: 200, runDays: 8, prepares: 8, drains: 3, instrumentMonths: 2, months: 2 });
  });

  it("counts a Prepare but no drain before the first run it has no history for", () => {
    const h = instrumentHistory([month("2026-09", "2026-09-02T08:00:00Z", "2026-09-29T08:00:00Z")], null, 1);
    expect(h).toMatchObject({ prepares: 4, drains: 1 });
  });
});

describe("applyFluidics", () => {
  const items = [
    item("5800", "06997503190", "TEST", 15, 4200),
    item("6800", "06997538190", "TEST", 3.1, 3500),
    item("6800", "OTHER", "TEST", 1, 1),
  ];
  const national = { "5800": hist({ runs: 100, samples: 1000, pairs: 100, prepares: 10, drains: 0 }), "6800": hist({ runs: 100, pairs: 150, samples: 9000, prepares: 50 }) };

  it("uses the account's own history when it has enough runs, else the national pool, and leaves other items alone", () => {
    const own = { "5800": hist({ runs: 25, samples: 100, pairs: 25, prepares: 10, drains: 5 }), "6800": hist({ runs: 5, pairs: 5, samples: 400, prepares: 5 }) };
    const { items: out, basis } = applyFluidics(items, DEFAULT_FLUIDICS, national, own);
    expect(basis.find((b) => b.system === "5800")?.source).toBe("account");
    expect(basis.find((b) => b.system === "6800")?.source).toBe("national"); // 5 runs < minRuns 20
    expect(out[0].consumption).toBeCloseTo(consumptionFor(rule("5800", "wash"), own["5800"])!.used, 6);
    // 6800 lysis becomes a per-run item
    expect(out[1].driver).toBe("BATCH");
    expect(out[1].consumption).toBeCloseTo(consumptionFor(rule("6800", "lysis"), national["6800"])!.used, 6);
    expect(out[2]).toBe(items[2]);
  });

  it("overwrites rather than compounds when applied twice", () => {
    const once = applyFluidics(items, DEFAULT_FLUIDICS, national, null).items;
    const twice = applyFluidics(once, DEFAULT_FLUIDICS, national, null).items;
    expect(twice.map((i) => i.consumption)).toEqual(once.map((i) => i.consumption));
  });

  it("keeps the master figure when there is no history", () => {
    expect(applyFluidics(items, DEFAULT_FLUIDICS, {}, null).items).toEqual(items);
  });

  it("specimen diluent: scales to the master's 288-test sets and keeps its unit text", () => {
    const dil = { ...item("5800", "06997511190", "TEST", 1, 4), coverage: 288, unitText: "Tests per Set" } as ItemLite;
    const h = hist({ runs: 40, samples: 480, pairs: 40, prepares: 20, drains: 4 });
    const { items: [out], basis: [b] } = applyFluidics([dil], DEFAULT_FLUIDICS, { "5800": h }, null);
    // Master rate 3,100/1,152 mL per test x 480 + 52 x 20 Prepare + 440 x 4 drains; one box gives 3,100 mL and holds
    // 4 x 288 = 1,152 units.
    const boxes = ((3100 / 1152) * 480 + 52 * 20 + 440 * 4) / 3100;
    expect(out.consumption * 480 / (4 * 288)).toBeCloseTo(boxes, 6);
    expect(out.unitText).toBe("Tests per Set");
    expect(b.reagent).toBe("diluent");
  });

  it("6800/8800 specimen diluent: no history = exactly the master rate; Prepare and new bottles only add to it", () => {
    const dil = { ...item("6800", "06997511190", "TEST", 1, 4), coverage: 288, unitText: "Tests per Set" } as ItemLite;
    const quiet = applyFluidics([dil], DEFAULT_FLUIDICS, { "6800": hist({ runs: 100, samples: 9600, pairs: 100, instrumentMonths: 0 }) }, null).items[0];
    expect(quiet.consumption).toBeCloseTo(1, 6);
    const busy = applyFluidics([dil], DEFAULT_FLUIDICS, { "6800": hist({ runs: 100, samples: 9600, pairs: 100, prepares: 30 }) }, null).items[0];
    expect(busy.consumption).toBeCloseTo(1 + ((104 * 30 + 161) * 1152) / (2860 * 9600), 6);
  });
});

describe("resolveFluidicsConfig", () => {
  it("falls back to the defaults for missing or invalid values and caps usable at the pack", () => {
    const c = resolveFluidicsConfig({ minRuns: -3, rules: [{ system: "5800", reagent: "wash", drainMl: 1500, usableMl: 9999, perUnitMl: "x" }] });
    expect(c.minRuns).toBe(DEFAULT_FLUIDICS.minRuns);
    const w = c.rules.find((r) => r.system === "5800" && r.reagent === "wash")!;
    expect(w).toMatchObject({ drainMl: 1500, usableMl: 4200, perUnitMl: 15, materialNo: "06997503190", driver: "TEST" });
    expect(resolveFluidicsConfig(null)).toEqual(DEFAULT_FLUIDICS);
  });
});
