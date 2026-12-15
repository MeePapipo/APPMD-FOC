-- CreateTable
CREATE TABLE "InstrumentRunMonth" (
    "id" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "runs" INTEGER NOT NULL,
    "pairs" INTEGER NOT NULL,
    "samples" INTEGER NOT NULL,
    "runDays" INTEGER NOT NULL,
    "prepares" INTEGER NOT NULL,
    "drains" INTEGER NOT NULL,
    "firstRunAt" TIMESTAMP(3) NOT NULL,
    "lastRunAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstrumentRunMonth_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FluidicsSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "windowMonths" INTEGER NOT NULL DEFAULT 6,
    "config" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FluidicsSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InstrumentRunMonth_month_idx" ON "InstrumentRunMonth"("month");

-- CreateIndex
CREATE UNIQUE INDEX "InstrumentRunMonth_instrumentId_month_key" ON "InstrumentRunMonth"("instrumentId", "month");

-- AddForeignKey
ALTER TABLE "InstrumentRunMonth" ADD CONSTRAINT "InstrumentRunMonth_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "Instrument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
