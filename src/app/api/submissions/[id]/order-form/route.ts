import { requireApiUser } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { loadSubmissionDoc } from "@/lib/export/submission-doc";
import { fillOrderForm, OrderFormError, orderFormItems } from "@/lib/export/orderForm";
import { buildQuotaCheckText } from "@/lib/calc/quotaCheck";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The order desk's FOC Order Form, filled in for this submission (see src/lib/export/orderForm.ts). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireApiUser();
  if (guard instanceof Response) return guard;

  const { id } = await params;
  // Same access rule as the PDF/Excel summary: a rep only their own orders.
  const doc = await loadSubmissionDoc(id, guard);
  if (!doc) return Response.json({ error: "Not found" }, { status: 404 });

  const template = await prisma.orderFormTemplate.findUnique({ where: { id: "singleton" }, select: { data: true } });
  if (!template) {
    return Response.json({ error: "No FOC Order Form has been uploaded yet. Ask an admin to upload it under Admin > Settings." }, { status: 404 });
  }

  const { items, missingDksh } = orderFormItems(doc);
  const reason = [
    buildQuotaCheckText({ check: doc.quotaCheck, reason: doc.quotaReason, note: doc.quotaNote, missingDksh }),
    `อ้างอิงแอป FOC: ${doc.fileStem}`,
  ].join("\n");

  try {
    const buffer = await fillOrderForm(new Uint8Array(template.data), {
      soldToCode: doc.accountDkshCode,
      createdBy: doc.repName ? `${doc.repName} (${doc.repEmail})` : doc.repEmail,
      reason,
      items,
    });
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": XLSX_MIME,
        "Content-Disposition": `attachment; filename="${doc.fileStem}-order-form.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (cause) {
    if (cause instanceof OrderFormError) return Response.json({ error: cause.message }, { status: 422 });
    throw cause;
  }
}
