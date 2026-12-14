import type { AllowanceInfo } from "./preview";

/**
 * The over-quota check behind the Calculator's allowance table, the submit
 * endpoint and the FOC Order Form. One place, so the screen, the server and the
 * exported form can never disagree about which lines are over or what is
 * recommended.
 *
 * Levels, per line of this order (the same rule the allowance table always used):
 *   over    - this order goes past the remaining allowance, and the account ends up
 *             more than `grace` past its quota (red)
 *   warning - past the quota, but by no more than +1 per reagent bill this year (yellow)
 *   full    - takes exactly what is left
 *   within  - leaves some allowance
 */
export type QuotaLevel = "over" | "warning" | "full" | "within";

/** Why a rep is sending more than the account's quota. Labels are rep-facing. */
export const QUOTA_REASONS = [
  { code: "BREAKDOWN", label: "Instrument breakdown / compensation", th: "เครื่องเสีย / ชดเชย" },
  { code: "CONTRACT", label: "Contract / tender terms", th: "ตามสัญญา / tender" },
  { code: "RESERVOIR_5800", label: "cobas 5800 onboard expiry (wash/diluent)", th: "cobas 5800 reservoir หมดอายุ onboard (wash/diluent)" },
  { code: "REINIT", label: "Frequent shutdown / re-initialisation", th: "เปิดปิดเครื่องบ่อย / re-initialise" },
  { code: "VALIDATION", label: "Validation / new assay / EQA", th: "Validation / assay ใหม่ / EQA" },
  { code: "EXPIRED", label: "Site stock expired", th: "ของที่หน้างานหมดอายุ" },
  { code: "OTHER", label: "Other (explain in the note)", th: "อื่น ๆ" },
] as const;

export type QuotaReasonCode = (typeof QUOTA_REASONS)[number]["code"];
export const QUOTA_REASON_CODES = QUOTA_REASONS.map((r) => r.code) as [QuotaReasonCode, ...QuotaReasonCode[]];
export const quotaReasonOf = (code: string | null | undefined) => QUOTA_REASONS.find((r) => r.code === code) ?? null;

/** The parts of an order line the check needs. */
export interface QuotaCheckInput {
  materialNo: string;
  description: string;
  /** null = the rep did not state a stock level. */
  stockOnHand: number | null;
  afterStockQty: number;
  finalQty: number;
  unitPrice: number | null;
}

export interface QuotaCheckLine {
  materialNo: string;
  description: string;
  given: number;
  entitled: number;
  remaining: number;
  stockOnHand: number | null;
  afterStockQty: number;
  finalQty: number;
  /** The most this order can carry without going red, never more than the formula after stock. */
  recommendedQty: number;
  /** Total past the quota once this order is counted (negative = still inside it). */
  pastQuota: number;
  level: QuotaLevel;
  /** Value of the packs past the quota on this order (0 unless red or yellow). */
  overValue: number;
}

/** Snapshot stored on the Submission, and what the order form and the history page print. */
export interface QuotaCheck {
  asOf: string | null;
  year: number | null;
  grace: number;
  lines: QuotaCheckLine[];
  overCount: number;
  warningCount: number;
  overValue: number;
}

export function lineLevel(given: number, entitled: number, finalQty: number, grace: number): { level: QuotaLevel; pastQuota: number } {
  const remaining = entitled - given;
  const over = Math.max(0, finalQty - Math.max(remaining, 0));
  const pastQuota = given + finalQty - entitled;
  const level: QuotaLevel =
    over > 0 ? (pastQuota > grace ? "over" : "warning") : finalQty > 0 && remaining === finalQty ? "full" : "within";
  return { level, pastQuota };
}

export function recommendedQty(remaining: number, afterStockQty: number, grace: number): number {
  return Math.max(0, Math.min(afterStockQty, Math.floor(remaining + grace)));
}

export function buildQuotaCheck(allowance: AllowanceInfo, lines: QuotaCheckInput[]): QuotaCheck {
  const out: QuotaCheckLine[] = [];
  for (const line of lines) {
    const a = allowance.lines[line.materialNo];
    if (!a) continue; // no quota rule for this item
    const { level, pastQuota } = lineLevel(a.given, a.entitled, line.finalQty, allowance.grace);
    // Packs on this order beyond what was left (only what this order adds, not earlier excess).
    const packsPast = level === "over" || level === "warning" ? Math.min(line.finalQty, Math.max(0, pastQuota)) : 0;
    out.push({
      materialNo: line.materialNo,
      description: line.description,
      given: a.given,
      entitled: a.entitled,
      remaining: a.remaining,
      stockOnHand: line.stockOnHand,
      afterStockQty: line.afterStockQty,
      finalQty: line.finalQty,
      recommendedQty: recommendedQty(a.remaining, line.afterStockQty, allowance.grace),
      pastQuota,
      level,
      overValue: packsPast * (line.unitPrice ?? 0),
    });
  }
  out.sort((x, y) => y.pastQuota - x.pastQuota || x.description.localeCompare(y.description));
  return {
    asOf: allowance.asOf,
    year: allowance.year,
    grace: allowance.grace,
    lines: out,
    overCount: out.filter((l) => l.level === "over").length,
    warningCount: out.filter((l) => l.level === "warning").length,
    overValue: out.filter((l) => l.level === "over").reduce((s, l) => s + l.overValue, 0),
  };
}

/** What the rep still has to fill in before an over-quota order can be confirmed; empty = nothing. */
export function quotaCheckMissing(check: QuotaCheck | null, reason: string | null | undefined, note: string | null | undefined): {
  stockFor: string[];
  reason: boolean;
  note: boolean;
} {
  const red = check?.lines.filter((l) => l.level === "over") ?? [];
  if (red.length === 0) return { stockFor: [], reason: false, note: false };
  return {
    stockFor: red.filter((l) => l.stockOnHand === null).map((l) => l.materialNo),
    reason: !quotaReasonOf(reason),
    note: reason === "OTHER" && !note?.trim(),
  };
}

export const quotaCheckComplete = (m: ReturnType<typeof quotaCheckMissing>) => m.stockFor.length === 0 && !m.reason && !m.note;

const n = (x: number) => x.toLocaleString("en-US");

/** "KIT COBAS 58/68/8800 WASH IVD" -> "WASH": the shared prefix and suffix only make the list harder to scan. */
export const shortName = (description: string) =>
  description.replace(/^KIT\s+COBAS\s+58\/68\/8800\s+/i, "").replace(/\s+IVD$/i, "").trim() || description;

/**
 * The "Reason for request" text of the FOC Order Form: short enough to read in the
 * approval e-mail, Thai because that is what the approvers and order desk read.
 */
export function buildQuotaCheckText(args: {
  check: QuotaCheck | null;
  reason: string | null;
  note: string | null;
  missingDksh?: string[];
}): string {
  const { check, reason, note, missingDksh = [] } = args;
  const parts: string[] = [];
  const red = (check?.lines ?? []).filter((l) => l.level === "over")
    // Biggest money first: that is where the approver's attention should go.
    .sort((a, b) => b.overValue - a.overValue || b.pastQuota - a.pastQuota);
  const yellow = (check?.lines ?? []).filter((l) => l.level === "warning");
  const baht = (v: number) => `฿${n(Math.round(v))}`;

  if (!check || check.lines.length === 0) {
    parts.push("Quota check: ไม่มีรายการที่มีโควตากำหนด");
  } else if (red.length === 0) {
    parts.push("ของแถมในบิลนี้อยู่ในโควตา");
  } else {
    // 1. The verdict, 2. the rep's reason, 3. what to cut: the approver can stop reading after any line.
    parts.push(`บิลนี้ขอของแถมเกินโควตา ${red.length} รายการ${check.overValue > 0 ? ` มูลค่าส่วนที่เกิน ≈ ${baht(check.overValue)}` : ""} รบกวนหัวหน้าพิจารณา`);
    const r = quotaReasonOf(reason);
    parts.push(`เหตุผลจากผู้แทน: ${r ? r.th : "ไม่ได้ระบุ"}${note?.trim() ? ` (${note.trim()})` : ""}`);
    parts.push("รายการที่เกิน (ขอ → ระบบแนะนำ):");
    for (const l of red) {
      parts.push(
        `• ${shortName(l.description)}: ขอ ${n(l.finalQty)} → แนะนำ ${n(l.recommendedQty)} | ปีนี้ได้ไปแล้ว ${n(l.given)} จากโควตา ${n(l.entitled)} | stock หน้างาน ${l.stockOnHand === null ? "ไม่ได้ระบุ" : n(l.stockOnHand)}${l.overValue > 0 ? ` | ≈ ${baht(l.overValue)}` : ""}`,
      );
    }
  }
  if (yellow.length > 0) {
    parts.push(`เกินเล็กน้อย ยังอยู่ในเกณฑ์ (+1 ต่อบิล) ${yellow.length} รายการ: ${yellow.map((l) => shortName(l.description)).join(", ")}`);
  }
  if (missingDksh.length > 0) parts.push(`ไม่มีรหัส DKSH กรุณากรอกเอง: ${missingDksh.join(", ")}`);
  if (check?.asOf && check.lines.length > 0) parts.push(`(ยอดที่ได้ไปแล้วจาก billing Tableau ถึง ${check.asOf})`);
  return parts.join("\n");
}
