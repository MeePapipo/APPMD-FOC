import { describe, expect, it } from "vitest";
import { annualQuotaLine, annualSortValue, annualYearSummary, compactThb, formatOverPct, itemsLine, kpiSummary, productLabel, quotaSortValue } from "./accountQuota";
import { kpiVerdict } from "./segmentKpi";

const kpi = (givenCost: number, allowanceCost: number, revenue = 1_000_000) =>
  kpiVerdict({ segments: [{ key: "hpv_6800_mid", label: "HPV", group: "HPV", system: "6800", revenue, revenueYr: revenue, targetPct: 20 }], givenCost, allowanceCost, warnMultiple: 1.5, minCostYr: 300_000, annualFactor: 1 });

describe("account quota helpers", () => {
  it("compacts THB", () => {
    expect(compactThb(900)).toBe("900");
    expect(compactThb(48_200)).toBe("48.2K");
    expect(compactThb(480_000)).toBe("480K");
    expect(compactThb(1_234_567)).toBe("1.2M");
    expect(compactThb(-2_000_000)).toBe("-2M");
  });
  it("formats the percentage", () => {
    expect(formatOverPct(54.3)).toBe("+54.3%");
    expect(formatOverPct(-12)).toBe("-12%");
    expect(formatOverPct(null)).toBe("no entitlement");
  });
  it("summarises the KPI: status, cost/revenue vs target, the split", () => {
    expect(kpiSummary(null)).toBeNull();
    expect(kpiSummary(kpi(860_000, 250_000))).toEqual({ status: "act", label: "Act", line: "86% vs 20% target", split: "Over Quota 610K · Low volume 50K" });
    expect(kpiSummary(kpi(150_000, 100_000))).toMatchObject({ status: "on", split: null });
    expect(kpiSummary(kpi(100, 0, 0))).toMatchObject({ status: "none", line: null });
  });
  it("words the item line", () => {
    expect(itemsLine(3, 0)).toBe("Items over quota: 3 red");
    expect(itemsLine(1, 4)).toBe("Items over quota: 1 red · 4 yellow");
    expect(itemsLine(0, 0)).toBeNull();
  });
  it("orders flagged first, then how far above target, then no verdict", () => {
    const flagged = quotaSortValue({ kpi: kpi(400_000, 0), flagged: true });
    const far = quotaSortValue({ kpi: kpi(90_000, 0, 100_000), flagged: false }); // Act but under the minimum cost
    const near = quotaSortValue({ kpi: kpi(25_000, 0, 100_000), flagged: false });
    const none = quotaSortValue({ kpi: null, flagged: false });
    expect(flagged).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(none);
  });
  it("puts an account flagged only for FOC with no sale with the flagged ones, even without a rating", () => {
    const focOnly = quotaSortValue({ kpi: kpi(10_000, 0), flagged: true }); // On target, FOC with no sale over its limit
    const watch = quotaSortValue({ kpi: kpi(250_000, 0), flagged: false });
    const focNoRevenue = quotaSortValue({ kpi: kpi(10_000, 0, 0), flagged: true });
    expect(focOnly).toBeGreaterThan(watch);
    expect(focNoRevenue).toBeGreaterThan(watch);
  });
  it("sorts excluded accounts last, however much they gave", () => {
    const ex = kpiVerdict({ segments: [{ key: "hpv_6800_hi", label: "HPV", group: "HPV", system: "6800", revenue: 1_000_000, revenueYr: 1_000_000, targetPct: 10 }], givenCost: 500_000, allowanceCost: 100_000, warnMultiple: 1.5, minCostYr: 300_000, annualFactor: 1, excluded: true });
    expect(quotaSortValue({ kpi: ex, flagged: false })).toBe(-1e15);
    expect(quotaSortValue({ kpi: kpi(25_000, 0, 100_000), flagged: false })).toBeGreaterThan(-1e15);
  });
  it("labels revenue with nothing to measure against as No target, not no revenue", () => {
    const noTarget = kpiVerdict({ segments: [{ key: "Other|6800", label: "Other assays", group: "Other", system: "6800", revenue: 300_000, revenueYr: 300_000, targetPct: null }], givenCost: 5_000, allowanceCost: 0, warnMultiple: 1.5, minCostYr: 300_000, annualFactor: 1 });
    expect(kpiSummary(noTarget)).toMatchObject({ status: "none", label: "No target" });
    expect(kpiSummary(kpi(100, 0, 0))).toMatchObject({ label: "No reagent revenue" });
  });
});

describe("annual-quota helpers", () => {
  it("summarises the matrix year", () => {
    const s = annualYearSummary({
      A: { quota: 10, free: 14, significant: true },
      B: { quota: 10, free: 3, significant: false },
      C: { quota: 0, free: 5, significant: false },
    });
    expect(s).toEqual({ itemsWithQuota: 2, itemsOver: 1, excessUnits: 4 });
  });
  it("words the list line and sorts by items over, then excess", () => {
    expect(annualQuotaLine({ itemsWithQuota: 14, itemsOver: 2, excessUnits: 9 })).toBe("2 of 14 items over quota");
    expect(annualQuotaLine({ itemsWithQuota: 0, itemsOver: 0, excessUnits: 0 })).toBeNull();
    expect(annualSortValue({ itemsWithQuota: 5, itemsOver: 2, excessUnits: 1 })).toBeGreaterThan(annualSortValue({ itemsWithQuota: 5, itemsOver: 1, excessUnits: 900 }));
    expect(quotaSortValue({ kpi: null, flagged: true, annual: { itemsWithQuota: 1, itemsOver: 1, excessUnits: 3 } })).toBe(1e12 + 3);
  });
  it("title-cases a Product", () => {
    expect(productLabel("MOLECULAR LAB")).toBe("Molecular Lab");
  });
});
