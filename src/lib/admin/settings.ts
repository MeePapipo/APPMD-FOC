import { z } from "zod";

/** Over-quota alert thresholds (AlertSettings). Percentages are of the entitled quantity. */
export const alertSettingsSchema = z
  .object({
    overPct6800: z.number().min(0).max(1000),
    overPct5800: z.number().min(0).max(1000),
    minOverUnits: z.number().min(0).max(1000),
    netOverPct: z.number().min(0).max(1000),
    netMinExcess: z.number().min(0).max(100_000_000),
    focStandaloneMin: z.number().min(0).max(100_000_000),
    /** Segment KPI: Watch up to this multiple of the target, Act above it. */
    warnMultiple: z.number().min(1).max(10),
    /** An Act account is flagged only from this annualised give-away cost (THB). */
    actMinCostYr: z.number().min(0).max(100_000_000),
    /** Account numbers with no segment target (tenders); leading zeros dropped. */
    kpiExcludedAccounts: z.array(z.string().trim().regex(/^\d{1,12}$/, "Account numbers are digits only").transform((n) => n.replace(/^0+/, "") || "0")).max(200),
  })
  .partial();

/** One segment's editable fields (the group, system and team are fixed per row). */
export const segmentTargetPatchSchema = z.object({
  key: z.string().trim().min(1).max(50),
  /** null = case by case (no target). */
  targetPct: z.number().min(0).max(1000).nullable(),
  minRevYr: z.number().min(0).max(1e10).nullable(),
  maxRevYr: z.number().min(0).max(1e10).nullable(),
  active: z.boolean(),
}).refine((t) => t.minRevYr === null || t.maxRevYr === null || t.minRevYr < t.maxRevYr, { message: "The revenue band's lower bound must be below its upper bound" });

/** Per-account TPB rules (TpbSettings). `accountFloorRatio` is a fraction: 0.5 = half the national TPB. */
export const accountTpbSettingsSchema = z
  .object({
    accountFloorRatio: z.number().min(0).max(1),
    accountMinRuns: z.number().int().min(1).max(1000),
    accountWindowMonths: z.number().int().min(1).max(24),
  })
  .partial();

/** Tableau PL3 product lines the FOC import keeps, e.g. ["MOLECULAR LAB"]. */
export const focImportSettingsSchema = z
  .object({
    allowedProductLines: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
    /** Products whose quota is the Calculator formula; the others use the annual Quota(Year). */
    formulaProducts: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
  })
  .partial();

export const settingsPatchSchema = z
  .object({ alert: alertSettingsSchema, tpb: accountTpbSettingsSchema, focImport: focImportSettingsSchema, segmentTargets: z.array(segmentTargetPatchSchema).max(100) })
  .partial()
  .refine((v) => Object.values(v).some((part) => part && (Array.isArray(part) ? part.length > 0 : Object.keys(part).length > 0)), {
    message: "No fields to update",
  });
