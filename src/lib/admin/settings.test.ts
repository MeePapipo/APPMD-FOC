import { describe, expect, it } from "vitest";
import { settingsPatchSchema } from "./settings";

describe("settingsPatchSchema", () => {
  it("accepts a partial alert or tpb change", () => {
    expect(settingsPatchSchema.safeParse({ alert: { overPct5800: 25 } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ tpb: { accountFloorRatio: 0.6, accountMinRuns: 10 } }).success).toBe(true);
  });
  it("rejects an empty patch", () => {
    expect(settingsPatchSchema.safeParse({}).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ alert: {} }).success).toBe(false);
  });
  it("rejects out-of-range values", () => {
    expect(settingsPatchSchema.safeParse({ tpb: { accountFloorRatio: 1.5 } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ tpb: { accountMinRuns: 0 } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ tpb: { accountMinRuns: 2.5 } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ alert: { overPct6800: -1 } }).success).toBe(false);
  });
  it("accepts the KPI settings and drops leading zeros from excluded accounts", () => {
    const r = settingsPatchSchema.safeParse({ alert: { warnMultiple: 1.5, actMinCostYr: 200000, kpiExcludedAccounts: ["0052612345"] } });
    expect(r.success && r.data.alert?.kpiExcludedAccounts).toEqual(["52612345"]);
    expect(settingsPatchSchema.safeParse({ alert: { warnMultiple: 0.5 } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ alert: { kpiExcludedAccounts: ["MOH"] } }).success).toBe(false);
  });
  it("accepts segment target edits; case by case is null; the band must be ordered", () => {
    const row = { key: "hpv_6800_mid", targetPct: 22, minRevYr: 500000, maxRevYr: 2000000, active: true };
    expect(settingsPatchSchema.safeParse({ segmentTargets: [row, { ...row, key: "hpv_5800_lo", targetPct: null }] }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ segmentTargets: [{ ...row, minRevYr: 3000000 }] }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ segmentTargets: [] }).success).toBe(false);
  });
});
