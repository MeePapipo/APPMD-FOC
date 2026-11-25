import { requireApiAdmin } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { settingsPatchSchema } from "@/lib/admin/settings";
import { DEFAULT_SEGMENT_TARGETS } from "@/lib/dashboard/segmentKpi";
import { loadSegmentTargets } from "@/lib/dashboard/segmentKpiContext";

export async function PATCH(request: Request) {
  const guard = await requireApiAdmin();
  if (guard instanceof Response) return guard;

  const parsed = settingsPatchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid request", details: parsed.error.issues }, { status: 400 });
  }
  const { alert, tpb, focImport, segmentTargets } = parsed.data;
  const actor = guard.email ?? "unknown";

  // Reject an unknown segment before anything is written, so a 400 never leaves half a save behind.
  if (segmentTargets && segmentTargets.length > 0) {
    const knownKeys = new Set([...DEFAULT_SEGMENT_TARGETS.map((t) => t.key), ...(await prisma.segmentTarget.findMany({ select: { key: true } })).map((t) => t.key)]);
    const unknown = segmentTargets.find((e) => !knownKeys.has(e.key));
    if (unknown) return Response.json({ error: `Unknown segment ${unknown.key}` }, { status: 400 });
  }
  const audit: { entity: string; before: unknown; after: unknown }[] = [];

  if (alert && Object.keys(alert).length > 0) {
    const before = await prisma.alertSettings.findUnique({ where: { id: "singleton" } });
    const after = await prisma.alertSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", ...alert },
      update: alert,
    });
    audit.push({ entity: "AlertSettings", before, after });
  }
  if (tpb && Object.keys(tpb).length > 0) {
    const before = await prisma.tpbSettings.findUnique({ where: { id: "singleton" } });
    const after = await prisma.tpbSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", ...tpb },
      update: { ...tpb, asOf: new Date() },
    });
    audit.push({ entity: "TpbSettings", before, after });
  }

  if (focImport && Object.keys(focImport).length > 0) {
    const before = await prisma.focImportSettings.findUnique({ where: { id: "singleton" } });
    const after = await prisma.focImportSettings.upsert({
      where: { id: "singleton" },
      create: { id: "singleton", ...focImport },
      update: focImport,
    });
    audit.push({ entity: "FocImportSettings", before, after });
  }

  if (segmentTargets && segmentTargets.length > 0) {
    // Only the target, the revenue band and active are editable; the row itself (group, system, team) is fixed.
    // A database without the seeded rows gets them created from the defaults first.
    const known = new Map(DEFAULT_SEGMENT_TARGETS.map((t) => [t.key, t]));
    const existing = new Map((await prisma.segmentTarget.findMany()).map((t) => [t.key, t]));
    for (const edit of segmentTargets) {
      const before = existing.get(edit.key) ?? null;
      const base = before ?? known.get(edit.key);
      if (!base) return Response.json({ error: `Unknown segment ${edit.key}` }, { status: 400 });
      const { key, ...fields } = edit;
      const same = before && before.targetPct === fields.targetPct && before.minRevYr === fields.minRevYr && before.maxRevYr === fields.maxRevYr && before.active === fields.active;
      if (same) continue;
      const after = await prisma.segmentTarget.upsert({
        where: { key },
        create: { key, label: base.label, group: base.group, system: base.system, team: base.team, sort: base.sort, ...fields },
        update: fields,
      });
      audit.push({ entity: `SegmentTarget:${key}`, before, after });
    }
  }

  await prisma.auditLog.createMany({
    data: audit.map((a) => ({
      userEmail: actor,
      action: "update",
      entity: a.entity.startsWith("SegmentTarget:") ? "SegmentTarget" : a.entity,
      entityId: a.entity.startsWith("SegmentTarget:") ? a.entity.slice("SegmentTarget:".length) : "singleton",
      before: a.before ? JSON.parse(JSON.stringify(a.before)) : undefined,
      after: JSON.parse(JSON.stringify(a.after)),
    })),
  });

  const [alertNow, tpbNow, importNow, targetsNow] = await Promise.all([
    prisma.alertSettings.findUnique({ where: { id: "singleton" } }),
    prisma.tpbSettings.findUnique({ where: { id: "singleton" } }),
    prisma.focImportSettings.findUnique({ where: { id: "singleton" } }),
    loadSegmentTargets(),
  ]);
  return Response.json({
    alert: alertNow ? { overPct6800: alertNow.overPct6800, overPct5800: alertNow.overPct5800, minOverUnits: alertNow.minOverUnits, netOverPct: alertNow.netOverPct, netMinExcess: alertNow.netMinExcess, focStandaloneMin: alertNow.focStandaloneMin, warnMultiple: alertNow.warnMultiple, actMinCostYr: alertNow.actMinCostYr, kpiExcludedAccounts: alertNow.kpiExcludedAccounts } : null,
    segmentTargets: targetsNow,
    focImport: importNow ? { allowedProductLines: importNow.allowedProductLines, formulaProducts: importNow.formulaProducts } : null,
    tpb: tpbNow ? { accountFloorRatio: tpbNow.accountFloorRatio, accountMinRuns: tpbNow.accountMinRuns, accountWindowMonths: tpbNow.accountWindowMonths } : null,
  });
}
