import { describe, expect, it } from "vitest";
import type { AssayLite } from "@/lib/calc/types";
import type { EntitlementRow } from "./entitlement";
import { DEFAULT_SEGMENT_TARGETS, allowanceCostOf, classifySegments, groupOf, kpiVerdict, makeUnitCost, type SegmentRevenue } from "./segmentKpi";

const assay = (system: string, code: string, materialNo: string): AssayLite =>
  ({ system, code, materialNo, description: code, dkshCode: null, batchRow: null, batchLabel: null, packSize: 96, price: 0 }) as unknown as AssayLite;
const ASSAYS = [
  assay("6800", "HPV", "HPV-KIT"), assay("5800", "HPV", "HPV-KIT"),
  assay("6800", "HBV", "HBV-KIT"), assay("5800", "HBV", "HBV-KIT"),
  assay("6800", "MPX", "MPX-KIT"), assay("5800", "MPX", "MPX-KIT"),
  assay("4800", "HPV4800_240", "HPV48-KIT"), assay("4800", "EGFR_TISSUE", "EGFR-KIT"),
  assay("6800", "CTNG", "CTNG-KIT"),
];
const classify = (rev: Record<string, number>, platform = "6800", team: string | null = "TH - North", annualFactor = 1) =>
  classifySegments({ revenueByMaterial: new Map(Object.entries(rev)), assays: ASSAYS, platform, team, annualFactor, targets: DEFAULT_SEGMENT_TARGETS });

describe("groupOf", () => {
  it("maps assay codes to the deck's groups", () => {
    expect(groupOf("MPX")).toBe("MPX");
    expect(groupOf("HPV")).toBe("HPV");
    expect(groupOf("HPV4800_SP960")).toBe("HPV 4800");
    expect(groupOf("KRASV2_PLASMA")).toBe("Onco 4800");
    expect(groupOf("HIVQL_DBS")).toBe("Virology");
    expect(groupOf("CTNG")).toBe("Other");
  });
});

describe("classifySegments", () => {
  it("puts HPV 6800 in a tier by annualised revenue", () => {
    expect(classify({ "HPV-KIT": 2_500_000 })[0]).toMatchObject({ key: "hpv_6800_hi", targetPct: 10 });
    expect(classify({ "HPV-KIT": 1_000_000 })[0]).toMatchObject({ key: "hpv_6800_mid", targetPct: 22 });
    expect(classify({ "HPV-KIT": 400_000 })[0]).toMatchObject({ key: "hpv_6800_lo", targetPct: 35 });
    // 10 months loaded: 1.8 M x 1.2 = 2.16 M a year -> top tier.
    expect(classify({ "HPV-KIT": 1_800_000 }, "6800", null, 1.2)[0]).toMatchObject({ key: "hpv_6800_hi" });
  });
  it("uses the 5800 rows on a 5800 account; small HPV 5800 has no target", () => {
    expect(classify({ "HBV-KIT": 1 }, "5800")[0]).toMatchObject({ key: "vir_5800", targetPct: 13 });
    expect(classify({ "HPV-KIT": 100_000 }, "5800")[0]).toMatchObject({ key: "hpv_5800_lo", targetPct: null });
  });
  it("gives Thai Red Cross MPX its own target, hospitals the other", () => {
    expect(classify({ "MPX-KIT": 1 }, "6800", "TH - ThaiRedCross")[0]).toMatchObject({ key: "mpx_trc", targetPct: 26 });
    expect(classify({ "MPX-KIT": 1 }, "6800", "TH - South")[0]).toMatchObject({ key: "mpx_hosp", targetPct: 11 });
  });
  it("counts 4800 kits on 4800 whatever the platform, other assays without a target", () => {
    const segs = classify({ "HPV48-KIT": 300, "EGFR-KIT": 200, "CTNG-KIT": 100 }, "both+4800");
    expect(segs.map((s) => [s.key, s.targetPct])).toEqual([["hpv_4800", 24], ["onco_4800", 10], ["Other|6800", null]]);
  });
  it("keeps credit notes and drops materials that are not main reagents", () => {
    const segs = classify({ "HBV-KIT": 1000, "COLLECTION-MEDIA": 500 });
    expect(segs).toHaveLength(1);
    expect(classify({ "HBV-KIT": -200 })[0].revenue).toBe(-200);
  });
});

const seg = (revenue: number, targetPct: number | null): SegmentRevenue => ({ key: "k", label: "k", group: "HPV", system: "6800", revenue, revenueYr: revenue, targetPct });
const verdict = (givenCost: number, allowanceCost: number, segments = [seg(1000, 20)], extra: Partial<Parameters<typeof kpiVerdict>[0]> = {}) =>
  kpiVerdict({ segments, givenCost, allowanceCost, warnMultiple: 1.5, minCostYr: 0, annualFactor: 1, ...extra });

describe("kpiVerdict", () => {
  it("rates cost/revenue against the target: on, watch up to 1.5x, act above", () => {
    expect(verdict(200, 100).status).toBe("on");
    expect(verdict(300, 100).status).toBe("watch");
    expect(verdict(301, 100).status).toBe("act");
    expect(verdict(300, 100)).toMatchObject({ costPct: 30, targetPct: 20, ratio: 1.5, targetCost: 200 });
  });
  it("splits the excess into low volume (formula above target) and above formula", () => {
    // target 200, formula 260, given 500: 60 low volume, 240 above formula.
    expect(verdict(500, 260)).toMatchObject({ excess: 300, lowVolume: 60, aboveFormula: 240 });
    // given within the formula: the whole excess is low volume.
    expect(verdict(250, 260)).toMatchObject({ excess: 50, lowVolume: 50, aboveFormula: 0 });
    // formula below target: everything above target is above formula.
    expect(verdict(500, 150)).toMatchObject({ lowVolume: 0, aboveFormula: 300 });
    expect(verdict(100, 260)).toMatchObject({ excess: -100, lowVolume: 0, aboveFormula: 0 });
  });
  it("lets a segment without a target take its revenue share of the allowance", () => {
    // 1000 at 20% = 200, plus half of the 300 allowance for the untargeted half of the revenue.
    expect(verdict(350, 300, [seg(1000, 20), seg(1000, null)]).targetCost).toBe(350);
  });
  it("flags Act accounts only from the annualised minimum cost", () => {
    expect(verdict(500, 100, undefined, { minCostYr: 1000, annualFactor: 1.2 }).flagged).toBe(false);
    expect(verdict(900, 100, undefined, { minCostYr: 1000, annualFactor: 1.2 }).flagged).toBe(true);
    expect(verdict(250, 100, undefined, { minCostYr: 0 }).flagged).toBe(false); // Watch is never flagged
  });
  it("has no verdict without revenue, and none for excluded accounts", () => {
    expect(verdict(500, 0, []).status).toBe("none");
    expect(verdict(500, 0, [seg(-100, 20)]).status).toBe("none");
    const ex = verdict(5000, 100, undefined, { excluded: true });
    expect(ex).toMatchObject({ status: "excluded", flagged: false, targetCost: 100 });
  });
});

describe("allowance cost", () => {
  it("values the non-optional quota rows at the national unit cost, else 72% of master price", () => {
    const unit = makeUnitCost(new Map([["A", { cost: 300, qty: 3 }], ["B", { cost: 100, qty: 1 }]]), [
      { materialNo: "B", price: 1000 }, { materialNo: "C", price: 50 },
    ] as never);
    expect(unit("A")).toBe(100);
    expect(unit("B")).toBe(720); // fewer than 3 given nationally: master price basis
    const row = (materialNo: string, expected: number, bucket: EntitlementRow["bucket"], optional = false) => ({ materialNo, expected, bucket, optional }) as EntitlementRow;
    expect(allowanceCostOf([row("A", 2, "within"), row("C", 10, "over"), row("A", 5, "within", true), row("A", 9, "reagent")], unit)).toBe(200 + 360);
  });
});
