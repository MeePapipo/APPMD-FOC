-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "dkshCode" TEXT;

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "quotaCheck" JSONB,
ADD COLUMN     "quotaNote" TEXT,
ADD COLUMN     "quotaReason" TEXT;

-- CreateTable
CREATE TABLE "OrderFormTemplate" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "fileName" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "uploadedByEmail" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderFormTemplate_pkey" PRIMARY KEY ("id")
);
