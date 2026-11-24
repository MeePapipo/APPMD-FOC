import { prisma } from "@/lib/prisma";
import type { AssayLite, ItemLite } from "@/lib/calc/types";
import type { EntitlementResult } from "./entitlement";
import { DEFAULT_ITEM_GROUPS } from "./itemGroups";
import { LEGACY_PRODUCT } from "./importSettings";
import {
  DEFAULT_SEGMENT_TARGETS, allowanceCostOf, classifySegments, kpiVerdict, makeUnitCost, revenueByMaterial,
  type KpiVerdict, type SegmentTargetDef, type UnitCostOf,
} from "./segmentKpi";

export type KpiSettings = { warnMultiple: number; actMinCostYr: number; kpiExcludedAccounts: string[] };
export const DEFAULT_KPI_SETTINGS: KpiSettings = { warnMultiple: 1.5, actMinCostYr: 200_000, kpiExcludedAccounts: [] };

export async function loadSegmentTargets(): Promise<SegmentTargetDef[]> {
  const rows = await prisma.segmentTarget.findMany({ orderBy: { sort: "asc" } });
  return rows.length ? rows : DEFAULT_SEGMENT_TARGETS;
}

export async function loadKpiSettings(): Promise<KpiSettings> {
  const row = await prisma.alertSettings.findUnique({ where: { id: "singleton" } });
  return row ? { warnMultiple: row.warnMultiple, actMinCostYr: row.actMinCostYr, kpiExcludedAccounts: row.kpiExcludedAccounts } : DEFAULT_KPI_SETTINGS;
}

export type KpiContext = KpiSettings & {
  targets: SegmentTargetDef[];
  unitCost: UnitCostOf;
  /** 12 / months loaded in the period. */
  annualFactor: number;
  monthsLoaded: number;
  excluded: Set<string>;
  assays: AssayLite[];
};

/**
 * Everything the KPI needs besides the account's own rows, for one period of one formula Product:
 * the targets, the settings, the national average cost per unit given (the same basis as the deck)
 * and the months loaded (to annualise revenue for the HPV tiers and the minimum cost).
 * `year` null = every loaded month.
 */
export async function loadKpiContext(year: number | null, product: string, assays: AssayLite[], items: ItemLite[]): Promise<KpiContext> {
  const productWhere = product === LEGACY_PRODUCT ? { OR: [{ product }, { product: null }] } : { product };
  const where = {
    AND: [
      productWhere,
      { OR: [{ category: null }, { category: { in: [...DEFAULT_ITEM_GROUPS] } }] },
      ...(year === null ? [] : [{ year }]),
    ],
  };
  const [targets, settings, costs, months] = await Promise.all([
    loadSegmentTargets(),
    loadKpiSettings(),
    prisma.focActual.groupBy({
      by: ["materialNo"],
      where: { AND: [...where.AND, { OR: [{ focQty: { gt: 0 } }, { bonusQty: { gt: 0 } }] }] },
      _sum: { focCost: true, bonusCost: true, focQty: true, bonusQty: true },
    }),
    prisma.focActual.groupBy({ by: ["year", "month"], where: { AND: [productWhere, ...(year === null ? [] : [{ year }])] } }),
  ]);
  const national = new Map<string, { cost: number; qty: number }>();
  for (const c of costs) {
    national.set(c.materialNo, { cost: (c._sum.focCost ?? 0) + (c._sum.bonusCost ?? 0), qty: (c._sum.focQty ?? 0) + (c._sum.bonusQty ?? 0) });
  }
  const monthsLoaded = months.length;
  return {
    ...settings,
    targets,
    unitCost: makeUnitCost(national, items),
    monthsLoaded,
    annualFactor: monthsLoaded > 0 ? 12 / monthsLoaded : 1,
    excluded: new Set(settings.kpiExcludedAccounts.map((n) => n.trim().replace(/^0+/, "")).filter(Boolean)),
    assays,
  };
}

/** One account's KPI verdict for the period its rows and entitlement cover. */
export function accountKpi(
  ctx: KpiContext,
  args: {
    rows: { materialNo: string; revenue?: number; focCost: number; bonusCost: number }[];
    entitlement: EntitlementResult;
    team: string | null;
    accountNumber: string | null;
  },
): KpiVerdict {
  const segments = classifySegments({
    revenueByMaterial: revenueByMaterial(args.rows),
    assays: ctx.assays,
    platform: args.entitlement.platform.platform,
    team: args.team,
    annualFactor: ctx.annualFactor,
    targets: ctx.targets,
  });
  const givenCost = args.rows.reduce((s, r) => s + r.focCost + r.bonusCost, 0);
  return kpiVerdict({
    segments,
    givenCost,
    allowanceCost: allowanceCostOf(args.entitlement.rows, ctx.unitCost),
    warnMultiple: ctx.warnMultiple,
    minCostYr: ctx.actMinCostYr,
    annualFactor: ctx.annualFactor,
    excluded: !!args.accountNumber && ctx.excluded.has(args.accountNumber),
  });
}

/** Whichever value appears on the most rows (team/rep can change mid-history). */
export function dominantValue(values: (string | null | undefined)[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: string | null = null;
  let n = 0;
  for (const [v, c] of counts) if (c > n) { best = v; n = c; }
  return best;
}
