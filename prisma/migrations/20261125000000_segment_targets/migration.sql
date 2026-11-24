-- AlterTable
ALTER TABLE "AlertSettings" ADD COLUMN     "actMinCostYr" DOUBLE PRECISION NOT NULL DEFAULT 200000,
ADD COLUMN     "kpiExcludedAccounts" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "warnMultiple" DOUBLE PRECISION NOT NULL DEFAULT 1.5;

-- CreateTable
CREATE TABLE "SegmentTarget" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "team" TEXT,
    "minRevYr" DOUBLE PRECISION,
    "maxRevYr" DOUBLE PRECISION,
    "targetPct" DOUBLE PRECISION,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SegmentTarget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SegmentTarget_key_key" ON "SegmentTarget"("key");

-- Seed: the targets agreed on 2026-11-25 (deck slide 13).
INSERT INTO "SegmentTarget" ("id", "key", "label", "group", "system", "team", "minRevYr", "maxRevYr", "targetPct", "sort", "updatedAt") VALUES
  ('seg_mpx_trc',      'mpx_trc',      'MPX — Thai Red Cross',       'MPX',       'any',  'TH - ThaiRedCross', NULL,    NULL,    26,   10,  CURRENT_TIMESTAMP),
  ('seg_mpx_hosp',     'mpx_hosp',     'MPX — hospital blood banks', 'MPX',       'any',  NULL,                NULL,    NULL,    11,   20,  CURRENT_TIMESTAMP),
  ('seg_vir_6800',     'vir_6800',     'Virology 6800/8800',         'Virology',  '6800', NULL,                NULL,    NULL,    12,   30,  CURRENT_TIMESTAMP),
  ('seg_vir_5800',     'vir_5800',     'Virology 5800',              'Virology',  '5800', NULL,                NULL,    NULL,    13,   40,  CURRENT_TIMESTAMP),
  ('seg_hpv_6800_hi',  'hpv_6800_hi',  'HPV 6800/8800 ≥ 2 M/yr',     'HPV',       '6800', NULL,                2000000, NULL,    10,   50,  CURRENT_TIMESTAMP),
  ('seg_hpv_6800_mid', 'hpv_6800_mid', 'HPV 6800/8800 0.5–2 M/yr',   'HPV',       '6800', NULL,                500000,  2000000, 22,   60,  CURRENT_TIMESTAMP),
  ('seg_hpv_6800_lo',  'hpv_6800_lo',  'HPV 6800/8800 < 0.5 M/yr',   'HPV',       '6800', NULL,                NULL,    500000,  35,   70,  CURRENT_TIMESTAMP),
  ('seg_hpv_5800_hi',  'hpv_5800_hi',  'HPV 5800 ≥ 0.5 M/yr',        'HPV',       '5800', NULL,                500000,  NULL,    23,   80,  CURRENT_TIMESTAMP),
  ('seg_hpv_5800_lo',  'hpv_5800_lo',  'HPV 5800 < 0.5 M/yr',        'HPV',       '5800', NULL,                NULL,    500000,  NULL, 90,  CURRENT_TIMESTAMP),
  ('seg_hpv_4800',     'hpv_4800',     'HPV 4800',                   'HPV 4800',  '4800', NULL,                NULL,    NULL,    24,   100, CURRENT_TIMESTAMP),
  ('seg_onco_4800',    'onco_4800',    'Oncology 4800',              'Onco 4800', '4800', NULL,                NULL,    NULL,    10,   110, CURRENT_TIMESTAMP);

-- MoH Cambodia (HPV tender) has no segment target.
UPDATE "AlertSettings" SET "kpiExcludedAccounts" = ARRAY['52619264']::TEXT[] WHERE "id" = 'singleton';
