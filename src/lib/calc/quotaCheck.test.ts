import { describe, expect, it } from "vitest";
import type { AllowanceInfo } from "./preview";
import { buildQuotaCheck, buildQuotaCheckText, lineLevel, quotaCheckComplete, quotaCheckMissing, recommendedQty } from "./quotaCheck";

const allowance = (lines: AllowanceInfo["lines"], grace = 2): AllowanceInfo => ({
  asOf: "2026-11",
  year: 2026,
  hasHistory: true,
  grace,
  lines,
});

const line = (materialNo: string, finalQty: number, stockOnHand: number | null = null, afterStockQty = finalQty) => ({
  materialNo,
  description: `Item ${materialNo}`,
  stockOnHand,
  afterStockQty,
  finalQty,
  unitPrice: 1000,
});

describe("lineLevel", () => {
  it("matches the allowance table's levels", () => {
    expect(lineLevel(5, 10, 3, 2).level).toBe("within");
    expect(lineLevel(5, 10, 5, 2).level).toBe("full");
    expect(lineLevel(5, 10, 7, 2)).toEqual({ level: "warning", pastQuota: 2 });
    expect(lineLevel(5, 10, 8, 2)).toEqual({ level: "over", pastQuota: 3 });
    // Already past the quota before this order: any further pack is past it.
    expect(lineLevel(12, 10, 1, 2)).toEqual({ level: "over", pastQuota: 3 });
  });
});

describe("recommendedQty", () => {
  it("is what fits in the remaining allowance plus grace, never more than the formula after stock", () => {
    expect(recommendedQty(5, 3, 2)).toBe(3);
    expect(recommendedQty(5, 10, 2)).toBe(7);
    expect(recommendedQty(-4, 10, 2)).toBe(0); // set zero: the account already has more than its quota
    expect(recommendedQty(0.5, 10, 0)).toBe(0);
  });
});

describe("buildQuotaCheck", () => {
  it("skips items without a quota rule, sorts the worst first and values only red packs in the headline", () => {
    const check = buildQuotaCheck(
      allowance({
        A: { given: 5, entitled: 10, remaining: 5 },
        B: { given: 20, entitled: 10, remaining: -10 },
        C: { given: 5, entitled: 10, remaining: 5 },
      }),
      [line("A", 7), line("B", 4, 12, 0), line("C", 2), line("Z", 99)],
    );
    expect(check.lines.map((l) => [l.materialNo, l.level])).toEqual([["B", "over"], ["A", "warning"], ["C", "within"]]);
    expect(check.overCount).toBe(1);
    expect(check.warningCount).toBe(1);
    expect(check.lines[0].recommendedQty).toBe(0);
    expect(check.overValue).toBe(4000);
  });
});

describe("quotaCheckMissing", () => {
  const check = buildQuotaCheck(allowance({ B: { given: 20, entitled: 10, remaining: -10 } }), [line("B", 4)]);

  it("asks for stock on every red line and a reason", () => {
    expect(quotaCheckMissing(check, null, null)).toEqual({ stockFor: ["B"], reason: true, note: false });
    const stated = buildQuotaCheck(allowance({ B: { given: 20, entitled: 10, remaining: -10 } }), [line("B", 4, 0)]);
    expect(quotaCheckComplete(quotaCheckMissing(stated, "CONTRACT", null))).toBe(true);
  });

  it("needs a note for Other, and nothing at all when no line is red", () => {
    expect(quotaCheckMissing(check, "OTHER", "  ").note).toBe(true);
    expect(quotaCheckMissing(check, "NOPE", null).reason).toBe(true);
    const fine = buildQuotaCheck(allowance({ A: { given: 0, entitled: 10, remaining: 10 } }), [line("A", 3)]);
    expect(quotaCheckComplete(quotaCheckMissing(fine, null, null))).toBe(true);
    expect(quotaCheckComplete(quotaCheckMissing(null, null, null))).toBe(true);
  });
});

describe("buildQuotaCheckText", () => {
  it("says the give-aways are within quota", () => {
    const check = buildQuotaCheck(allowance({ A: { given: 0, entitled: 10, remaining: 10 } }), [line("A", 3)]);
    expect(buildQuotaCheckText({ check, reason: null, note: null })).toBe("ของแถมในบิลนี้อยู่ในโควตา\n(ยอดที่ได้ไปแล้วจาก billing Tableau ถึง 2026-11)");
  });

  it("leads with the verdict and the reason, lists red lines by value and folds yellow ones into one line", () => {
    const check = buildQuotaCheck(
      allowance({
        "1": { given: 20, entitled: 10, remaining: -10 },
        "2": { given: 30, entitled: 10, remaining: -20 },
        "3": { given: 5, entitled: 10, remaining: 5 },
      }),
      [
        { ...line("1", 1, 12, 0), description: "KIT COBAS 58/68/8800 WASH IVD" },
        { ...line("2", 4, 0, 4), description: "KIT COBAS 58/68/8800 MGP IVD" },
        { ...line("3", 7), description: "cobas omni Processing Plate 24" },
      ],
    );
    const text = buildQuotaCheckText({ check, reason: "RESERVOIR_5800", note: "run 2 วัน/สัปดาห์", missingDksh: ["Foo × 1"] }).split("\n");
    expect(text).toEqual([
      "บิลนี้ขอของแถมเกินโควตา 2 รายการ มูลค่าส่วนที่เกิน ≈ ฿5,000 รบกวนหัวหน้าพิจารณา",
      "เหตุผลจากผู้แทน: cobas 5800 reservoir หมดอายุ onboard (wash/diluent) (run 2 วัน/สัปดาห์)",
      "รายการที่เกิน (ขอ → ระบบแนะนำ):",
      "• MGP: ขอ 4 → แนะนำ 0 | ปีนี้ได้ไปแล้ว 30 จากโควตา 10 | stock หน้างาน 0 | ≈ ฿4,000",
      "• WASH: ขอ 1 → แนะนำ 0 | ปีนี้ได้ไปแล้ว 20 จากโควตา 10 | stock หน้างาน 12 | ≈ ฿1,000",
      "เกินเล็กน้อย ยังอยู่ในเกณฑ์ (+1 ต่อบิล) 1 รายการ: cobas omni Processing Plate 24",
      "ไม่มีรหัส DKSH กรุณากรอกเอง: Foo × 1",
      "(ยอดที่ได้ไปแล้วจาก billing Tableau ถึง 2026-11)",
    ]);
  });
});
