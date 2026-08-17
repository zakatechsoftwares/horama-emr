-- CreateEnum
CREATE TYPE "BloodGroup" AS ENUM ('A_POSITIVE', 'A_NEGATIVE', 'B_POSITIVE', 'B_NEGATIVE', 'AB_POSITIVE', 'AB_NEGATIVE', 'O_POSITIVE', 'O_NEGATIVE');

-- CreateEnum
CREATE TYPE "BloodComponent" AS ENUM ('WHOLE_BLOOD', 'PACKED_RED_CELLS', 'FRESH_FROZEN_PLASMA', 'PLATELETS', 'CRYOPRECIPITATE');

-- CreateEnum
CREATE TYPE "BloodUnitStatus" AS ENUM ('AVAILABLE', 'RESERVED', 'ISSUED', 'TRANSFUSED', 'EXPIRED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "TransfusionRequestStatus" AS ENUM ('PENDING', 'CROSSMATCH_PENDING', 'CROSSMATCH_COMPLETE', 'READY', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CrossMatchResult" AS ENUM ('PENDING', 'COMPATIBLE', 'INCOMPATIBLE');

-- CreateEnum
CREATE TYPE "TransfusionReactionSeverity" AS ENUM ('NONE', 'MILD', 'MODERATE', 'SEVERE');

-- AlterEnum
ALTER TYPE "ServiceCategory" ADD VALUE 'BLOOD_BANK';

-- CreateTable
CREATE TABLE "blood_units" (
    "id" TEXT NOT NULL,
    "unitNumber" TEXT NOT NULL,
    "bloodGroup" "BloodGroup" NOT NULL,
    "component" "BloodComponent" NOT NULL,
    "volumeMl" INTEGER,
    "source" TEXT,
    "collectionDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3) NOT NULL,
    "status" "BloodUnitStatus" NOT NULL DEFAULT 'AVAILABLE',
    "screeningConfirmed" BOOLEAN NOT NULL DEFAULT true,
    "receivedById" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "blood_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfusion_requests" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT,
    "admissionId" TEXT,
    "requestedById" TEXT,
    "bloodGroup" "BloodGroup" NOT NULL,
    "component" "BloodComponent" NOT NULL,
    "unitsRequested" INTEGER NOT NULL DEFAULT 1,
    "urgency" TEXT NOT NULL DEFAULT 'ROUTINE',
    "indication" TEXT NOT NULL,
    "status" "TransfusionRequestStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transfusion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blood_cross_matches" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "bloodUnitId" TEXT NOT NULL,
    "performedById" TEXT,
    "result" "CrossMatchResult" NOT NULL DEFAULT 'PENDING',
    "sampleCollectedAt" TIMESTAMP(3),
    "resultAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blood_cross_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transfusion_records" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "bloodUnitId" TEXT NOT NULL,
    "administeredById" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "preTransfusionVitals" JSONB,
    "monitoringVitals" JSONB,
    "reactionOccurred" BOOLEAN NOT NULL DEFAULT false,
    "reactionSeverity" "TransfusionReactionSeverity" NOT NULL DEFAULT 'NONE',
    "reactionDetails" TEXT,
    "actionTaken" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transfusion_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "blood_units_unitNumber_key" ON "blood_units"("unitNumber");

-- CreateIndex
CREATE UNIQUE INDEX "transfusion_records_bloodUnitId_key" ON "transfusion_records"("bloodUnitId");

-- AddForeignKey
ALTER TABLE "blood_units" ADD CONSTRAINT "blood_units_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blood_cross_matches" ADD CONSTRAINT "blood_cross_matches_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "transfusion_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blood_cross_matches" ADD CONSTRAINT "blood_cross_matches_bloodUnitId_fkey" FOREIGN KEY ("bloodUnitId") REFERENCES "blood_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "blood_cross_matches" ADD CONSTRAINT "blood_cross_matches_performedById_fkey" FOREIGN KEY ("performedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "transfusion_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_bloodUnitId_fkey" FOREIGN KEY ("bloodUnitId") REFERENCES "blood_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_administeredById_fkey" FOREIGN KEY ("administeredById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

