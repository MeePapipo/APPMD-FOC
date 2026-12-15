import { z } from "zod";
import { requireApiAdmin } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { resolveFluidicsConfig } from "@/lib/calc/fluidics";

const ml = z.number().finite().min(0).max(100_000);
const bodySchema = z.object({
  enabled: z.boolean(),
  windowMonths: z.number().int().min(1).max(24),
  minRuns: z.number().int().min(1).max(10_000),
  rules: z.array(z.object({
    system: z.enum(["6800", "5800"]),
    reagent: z.enum(["wash", "lysis", "diluent"]),
    perUnitMl: ml, prepareMl: ml, drainMl: ml, lotChangeMlPerMonth: ml,
    packMl: ml.min(1), usableMl: ml.min(1),
  }).refine((r) => r.usableMl <= r.packMl, { message: "Usable volume cannot exceed the pack volume." })).max(6),
});

/** Admin save of the wash/lysis/diluent allowance settings (src/lib/calc/fluidics.ts). */
export async function PUT(request: Request) {
  const guard = await requireApiAdmin();
  if (guard instanceof Response) return guard;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Invalid settings." }, { status: 400 });
  const { enabled, windowMonths, minRuns, rules } = parsed.data;
  const before = await prisma.fluidicsSettings.findUnique({ where: { id: "singleton" } });
  const config = resolveFluidicsConfig({ minRuns, rules });
  await prisma.$transaction([
    prisma.fluidicsSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", enabled, windowMonths, config },
      update: { enabled, windowMonths, config },
    }),
    prisma.auditLog.create({
      data: {
        userEmail: guard.email ?? "unknown", action: "update", entity: "FluidicsSettings", entityId: "singleton",
        before: before ? { enabled: before.enabled, windowMonths: before.windowMonths, config: before.config ?? null } : undefined,
        after: { enabled, windowMonths, config },
      },
    }),
  ]);
  return Response.json({ ok: true });
}
