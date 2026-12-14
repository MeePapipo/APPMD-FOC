import type { Prisma } from "@prisma/client";
import { requireApiUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { computeForTests } from "@/lib/calc/service";
import { createSubmissionSchema } from "@/lib/calc/schema";
import { applyAdjustment, needsComment } from "@/lib/calc/adjust";
import type { SysCode } from "@/lib/calc/types";
import { loadAllowance } from "@/lib/dashboard/allowance";
import { buildQuotaCheck, quotaCheckComplete, quotaCheckMissing, shortName, type QuotaCheck } from "@/lib/calc/quotaCheck";

const SYS_ENUM: Record<SysCode, "S6800" | "S5800" | "S4800"> = {
  "6800": "S6800",
  "5800": "S5800",
  "4800": "S4800",
};

export async function POST(request: Request) {
  const guard = await requireApiUser();
  if (guard instanceof Response) return guard;
  const user = guard;

  const parsed = createSubmissionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid request", details: parsed.error.issues }, { status: 400 });
  }
  const { accountId, testsBySys, freeTestsBySys = {}, optionalTicked, adjustments = {}, additionalFoc = {}, quotaReason, quotaNote } = parsed.data;

  const account = await prisma.account.findUnique({ where: { id: accountId } });
  if (!account) return Response.json({ error: "Account not found" }, { status: 404 });

  const hasAnyTests = [testsBySys, freeTestsBySys].some((by) =>
    Object.values(by).some((v) => v && Object.values(v).some((n) => n > 0)),
  );
  if (!hasAnyTests) return Response.json({ error: "No test volumes entered" }, { status: 400 });

  let computed;
  try {
    computed = await computeForTests(testsBySys, { optionalTicked, freeTestsBySys }, account.id);
  } catch (cause) {
    console.error("submission compute failed", cause);
    return Response.json({ error: "Calculation failed. Please try again." }, { status: 500 });
  }
  const { result, items, assays, tpbInput, tpbBasis } = computed;

  // Quantities are always recomputed server-side; the client may only supply
  // the two human inputs (stock on hand and the manual adjustment), which are
  // applied here with the same helper the preview uses.
  const lines = items
    .map((item, index) => ({ item, row: result.rows[index] }))
    .filter(({ row }) => row.qty > 0)
    .map(({ item, row }) => {
      const included = !item.optional || optionalTicked?.[item.materialNo] === true;
      const adjusted = applyAdjustment(row.qty, item.price, adjustments[item.materialNo]);
      return {
        materialNo: item.materialNo,
        description: item.description,
        category: item.category,
        unitText: item.unitText,
        source: "CALCULATED" as const,
        driver: item.driver,
        systems: row.systems.map((system) => SYS_ENUM[system]),
        calculatedQty: adjusted.calculatedQty,
        stockOnHand: adjusted.stockOnHand,
        afterStockQty: adjusted.afterStockQty,
        adjustedQty: adjusted.adjustedQty,
        adjustComment: adjustments[item.materialNo]?.comment?.trim() || null,
        finalQty: adjusted.finalQty,
        unitPrice: item.price,
        // Unticked optional items stay on the record at zero value, matching
        // how the engine prices them, so the line history is complete.
        lineValue: included ? adjusted.lineValue : 0,
        onDemand: item.onDemand,
        optional: item.optional,
        included,
      };
    });

  // Overriding a driver-mandated quantity needs a written reason. Optional
  // give-aways are exempt — choosing how many to hand over is the rep's call.
  // This lives here, not in the zod schema, because only the engine knows
  // which materialNo is optional.
  const unexplained = items
    .filter((item) => needsComment(adjustments[item.materialNo], item.optional))
    .map((item) => item.materialNo);
  if (unexplained.length > 0) {
    return Response.json(
      { error: `A comment is required for the adjusted quantity on: ${unexplained.join(", ")}` },
      { status: 400 },
    );
  }

  // Free-choice give-aways: quantity comes from the rep, everything else from
  // the catalogue. An inactive or unknown materialNo is rejected outright
  // rather than saved at an unknown price.
  const requestedMaterials = Object.keys(additionalFoc);
  const catalogue = requestedMaterials.length
    ? await prisma.additionalFocItem.findMany({
        where: { materialNo: { in: requestedMaterials }, active: true },
      })
    : [];
  if (catalogue.length !== requestedMaterials.length) {
    const known = new Set(catalogue.map((item) => item.materialNo));
    const unknown = requestedMaterials.filter((m) => !known.has(m));
    return Response.json(
      { error: `Unknown additional FOC item(s): ${unknown.join(", ")}` },
      { status: 400 },
    );
  }

  const manualLines = catalogue.map((item) => {
    const qty = additionalFoc[item.materialNo];
    return {
      materialNo: item.materialNo,
      description: item.description,
      category: "Additional FOC",
      unitText: item.unitText,
      source: "MANUAL" as const,
      driver: null,
      systems: [],
      calculatedQty: qty,
      stockOnHand: null,
      afterStockQty: qty,
      adjustedQty: 0,
      adjustComment: null,
      finalQty: qty,
      unitPrice: item.price,
      lineValue: qty * (item.price ?? 0),
      onDemand: false,
      optional: false,
      included: true,
    };
  });

  const allLines = [...lines, ...manualLines];

  // The same over-quota check the Calculator showed, recomputed here so it cannot be skipped: a red line needs the
  // site's stock and a reason. Like the preview, a failure to load the allowance does not block the order.
  let quotaCheck: QuotaCheck | null = null;
  try {
    const allowance = await loadAllowance({
      accountNumber: account.accountNumber,
      reagents: result.reagents.map((r) => ({ materialNo: r.materialNo, description: r.description, qty: r.qty, freeQty: r.freeQty })),
      assays,
      items,
      tpbInput,
    });
    quotaCheck = buildQuotaCheck(
      allowance,
      lines.filter((line) => line.included).map((line) => ({
        materialNo: line.materialNo,
        description: line.description,
        stockOnHand: line.stockOnHand,
        afterStockQty: line.afterStockQty,
        finalQty: line.finalQty,
        unitPrice: line.unitPrice,
      })),
    );
  } catch (cause) {
    console.error("submission allowance failed", cause);
  }
  const missing = quotaCheckMissing(quotaCheck, quotaReason, quotaNote);
  if (!quotaCheckComplete(missing)) {
    const what = [
      missing.stockFor.length > 0
        ? `the stock on hand for ${missing.stockFor.map((m) => shortName(quotaCheck?.lines.find((l) => l.materialNo === m)?.description ?? m)).join(", ")}`
        : null,
      missing.reason ? "a reason for going over quota" : null,
      missing.note ? "a note explaining the reason" : null,
    ].filter(Boolean).join(" and ");
    return Response.json({ error: `This order goes over the account's quota: add ${what} (in Stock on hand and the Over quota check box). If you do not see them, reload the page and calculate again.` }, { status: 400 });
  }
  const overQuota = (quotaCheck?.overCount ?? 0) > 0;

  // The headline FOC figure has to be the post-stock, post-adjustment total
  // plus whatever the rep threw in by hand — result.focValue is the raw driver
  // output and would contradict the summary document the rep just approved.
  const focValue = allLines.reduce((sum, line) => sum + (line.included ? line.lineValue : 0), 0);
  const revenue = result.revenue;

  const submission = await prisma.submission.create({
    data: {
      accountId: account.id,
      accountNumber: account.accountNumber,
      accountName: account.accountName,
      createdById: user.id,
      createdByEmail: user.email ?? "",
      year: new Date().getFullYear(),
      tpbBasis: tpbBasis ?? undefined,
      quotaCheck: quotaCheck ? (quotaCheck as unknown as Prisma.InputJsonValue) : undefined,
      quotaReason: overQuota ? quotaReason : null,
      quotaNote: overQuota ? quotaNote?.trim() || null : null,
      revenue,
      focValue,
      focPct: revenue ? focValue / revenue : 0,
      assayInputs: {
        create: (["6800", "5800", "4800"] as SysCode[]).flatMap((sys) => {
          const paid = testsBySys[sys] ?? {};
          const free = freeTestsBySys[sys] ?? {};
          return [...new Set([...Object.keys(paid), ...Object.keys(free)])]
            .filter((code) => (paid[code] ?? 0) > 0 || (free[code] ?? 0) > 0)
            .map((code) => ({ system: SYS_ENUM[sys], assayCode: code, tests: paid[code] ?? 0, freeTests: free[code] ?? 0 }));
        }),
      },
      reagents: {
        create: result.reagents.map((reagent) => ({
          assayCode: reagent.code,
          description: reagent.description,
          materialNo: reagent.materialNo,
          dkshCode: reagent.dkshCode,
          systems: reagent.systems.map((system) => SYS_ENUM[system]),
          tests: reagent.tests,
          packSize: reagent.packSize,
          qty: reagent.qty,
          unitPrice: reagent.unitPrice,
          lineValue: reagent.value,
          freeQty: reagent.freeQty,
          freeTests: reagent.freeTests,
        })),
      },
      lines: { create: allLines },
    },
  });

  return Response.json({ id: submission.id });
}
