import { requireApiAdmin } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { OrderFormError, readOrderFormTemplate } from "@/lib/export/orderForm";

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Admin upload of the order desk's FOC Order Form. The file is kept as it is (the
 * app fills a copy per order), and its Customer Master gives each account the
 * Sold-to code the form wants (DKSH New Code, looked up by SAP code = accountNumber).
 */
export async function POST(request: Request) {
  const guard = await requireApiAdmin();
  if (guard instanceof Response) return guard;

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose the FOC Order Form (.xlsx) to upload." }, { status: 400 });
  if (file.size > MAX_BYTES) return Response.json({ error: "The file is larger than 10 MB." }, { status: 400 });
  const data = new Uint8Array(await file.arrayBuffer());

  let sapToDksh: Map<string, string>;
  try {
    ({ sapToDksh } = await readOrderFormTemplate(data));
  } catch (cause) {
    if (cause instanceof OrderFormError) return Response.json({ error: cause.message }, { status: 422 });
    console.error("order form template read failed", cause);
    return Response.json({ error: "Could not read this file as an Excel workbook." }, { status: 422 });
  }

  const accounts = await prisma.account.findMany({ select: { id: true, accountNumber: true, accountName: true, dkshCode: true, active: true } });
  const updates = accounts
    .map((a) => ({ ...a, next: sapToDksh.get(a.accountNumber.replace(/^0+/, "")) ?? null }))
    .filter((a) => a.next !== a.dkshCode);
  await prisma.$transaction([
    prisma.orderFormTemplate.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", fileName: file.name, data, uploadedByEmail: guard.email ?? "unknown" },
      update: { fileName: file.name, data, uploadedByEmail: guard.email ?? "unknown" },
    }),
    ...updates.map((a) => prisma.account.update({ where: { id: a.id }, data: { dkshCode: a.next } })),
    prisma.auditLog.create({
      data: {
        userEmail: guard.email ?? "unknown",
        action: "upload",
        entity: "OrderFormTemplate",
        entityId: "singleton",
        after: { fileName: file.name, bytes: data.length, customers: sapToDksh.size, accountCodesChanged: updates.length },
      },
    }),
  ]);

  const unmatched = accounts
    .filter((a) => a.active && !sapToDksh.has(a.accountNumber.replace(/^0+/, "")))
    .map((a) => `${a.accountNumber} ${a.accountName}`);
  return Response.json({
    fileName: file.name,
    customers: sapToDksh.size,
    matched: accounts.filter((a) => a.active).length - unmatched.length,
    unmatched,
  });
}
