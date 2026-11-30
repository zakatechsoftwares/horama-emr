-- AlterTable
ALTER TABLE "investigations" ADD COLUMN "clinicalDetails" TEXT,
ADD COLUMN "specimenType" TEXT,
ADD COLUMN "specimenSource" TEXT,
ADD COLUMN "specimenCollectedAt" TIMESTAMP(3),
ADD COLUMN "analyticalMethod" TEXT,
ADD COLUMN "interpretation" TEXT,
ADD COLUMN "hasCriticalResult" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "lab_parameters" ADD COLUMN "criticalLow" DOUBLE PRECISION,
ADD COLUMN "criticalHigh" DOUBLE PRECISION;
