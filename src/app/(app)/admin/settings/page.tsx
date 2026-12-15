import { requireAdmin } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { DEFAULT_ALERT } from "@/lib/dashboard/entitlement";
import { AdminSettingsForm } from "@/components/admin/AdminSettingsForm";
import { OrderFormTemplateControl } from "@/components/admin/OrderFormTemplateControl";
import { FluidicsSettingsControl } from "@/components/admin/FluidicsSettingsControl";
import { resolveFluidicsConfig } from "@/lib/calc/fluidics";
import { loadProductSettings } from "@/lib/dashboard/importSettings";
import { DEFAULT_KPI_SETTINGS, loadSegmentTargets } from "@/lib/dashboard/segmentKpiContext";
import { loadDbSize, STORAGE_LIMIT_MB, STORAGE_WARN_PCT } from "@/lib/admin/dbSize";

export default async function AdminSettingsPage() {
  await requireAdmin();
  const [alert, tpb, productSettings, dbSize, targets, orderForm, activeAccounts, withCode, fluidics, runMonths] = await Promise.all([
    prisma.alertSettings.findUnique({ where: { id: "singleton" } }),
    prisma.tpbSettings.findUnique({ where: { id: "singleton" } }),
    loadProductSettings(),
    loadDbSize(),
    loadSegmentTargets(),
    prisma.orderFormTemplate.findUnique({ where: { id: "singleton" }, select: { fileName: true, uploadedAt: true, uploadedByEmail: true } }),
    prisma.account.count({ where: { active: true } }),
    prisma.account.count({ where: { active: true, dkshCode: { not: null } } }),
    prisma.fluidicsSettings.findUnique({ where: { id: "singleton" } }),
    prisma.instrumentRunMonth.findMany({ distinct: ["month"], select: { month: true }, orderBy: { month: "asc" } }),
  ]);
  const fluidicsConfig = resolveFluidicsConfig(fluidics?.config);

  return (
    <div>
      <h1 className="mb-1 text-xl font-semibold text-ink">Settings</h1>
      <p className="mb-6 text-sm text-muted">
        The segment targets that rate each account, the rules that decide when an item counts as over quota, and how an account&apos;s own
        tests-per-run (TPB) is used in place of the national figure. Changes apply to the next
        calculation and the next Dashboard load; saved orders keep the TPB they were calculated with.
      </p>
      <p className={`mb-6 rounded-lg border px-3 py-2 text-sm ${dbSize.warn ? "border-warning/30 bg-warning-tint text-warning" : "border-line bg-canvas text-muted"}`}>
        Database: {dbSize.databaseMb.toFixed(0)} MB of {STORAGE_LIMIT_MB} MB ({dbSize.pct.toFixed(0)}%). FOC actuals: {dbSize.focActualRows.toLocaleString()} rows, {dbSize.focActualMb.toFixed(0)} MB.
        {dbSize.warn ? ` Over ${STORAGE_WARN_PCT}%: time to trim, for example by keeping only the Products you use or rolling old months into yearly rows.` : ""}
      </p>
      <OrderFormTemplateControl
        current={orderForm ? { fileName: orderForm.fileName, uploadedAt: orderForm.uploadedAt.toISOString(), uploadedByEmail: orderForm.uploadedByEmail, matched: withCode, active: activeAccounts } : null}
      />
      <FluidicsSettingsControl
        initial={{
          enabled: fluidics?.enabled ?? true,
          windowMonths: fluidics?.windowMonths ?? 6,
          minRuns: fluidicsConfig.minRuns,
          rules: fluidicsConfig.rules,
          coverage: runMonths.map((m) => m.month),
        }}
      />
      <AdminSettingsForm
        initial={{
          overPct6800: alert?.overPct6800 ?? DEFAULT_ALERT.overPct6800,
          warnMultiple: alert?.warnMultiple ?? DEFAULT_KPI_SETTINGS.warnMultiple,
          actMinCostYr: alert?.actMinCostYr ?? DEFAULT_KPI_SETTINGS.actMinCostYr,
          kpiExcludedAccounts: (alert?.kpiExcludedAccounts ?? []).join(", "),
          focStandaloneMin: alert?.focStandaloneMin ?? DEFAULT_ALERT.focStandaloneMin,
          overPct5800: alert?.overPct5800 ?? DEFAULT_ALERT.overPct5800,
          minOverUnits: alert?.minOverUnits ?? DEFAULT_ALERT.minOverUnits,
          floorPct: Math.round((tpb?.accountFloorRatio ?? 0.5) * 100),
          minRuns: tpb?.accountMinRuns ?? 8,
          windowMonths: tpb?.accountWindowMonths ?? 4,
          productLines: productSettings.allowed.join(", "),
          formulaProducts: productSettings.formula.join(", "),
        }}
        targets={targets.map((t) => ({ key: t.key, label: t.label, system: t.system, team: t.team, targetPct: t.targetPct, minRevYr: t.minRevYr, maxRevYr: t.maxRevYr, active: t.active }))}
      />
    </div>
  );
}
