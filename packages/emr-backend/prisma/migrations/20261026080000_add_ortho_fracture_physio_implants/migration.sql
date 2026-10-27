-- CreateEnum
CREATE TYPE "FractureManagementType" AS ENUM ('CONSERVATIVE', 'SURGICAL');

-- AlterEnum
ALTER TYPE "UserRole" ADD VALUE 'PHYSIOTHERAPIST';

-- CreateTable
CREATE TABLE "fracture_records" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "encounterId" TEXT,
    "admissionId" TEXT,
    "investigationId" TEXT,
    "anatomicalSite" TEXT NOT NULL,
    "fractureType" TEXT NOT NULL,
    "isOpen" BOOLEAN NOT NULL DEFAULT false,
    "isDisplaced" BOOLEAN NOT NULL DEFAULT false,
    "mechanismOfInjury" TEXT,
    "injuryDateTime" TIMESTAMP(3) NOT NULL,
    "managementType" "FractureManagementType" NOT NULL,
    "treatmentPlan" TEXT,
    "healingStatus" TEXT,
    "healingNotes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fracture_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "physio_sessions" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "admissionId" TEXT,
    "encounterId" TEXT,
    "sessionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "therapistId" TEXT NOT NULL,
    "exercisesPrescribed" TEXT NOT NULL,
    "painScore" INTEGER,
    "mobilityScore" INTEGER,
    "progressNotes" TEXT,
    "nextFollowUpDate" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "physio_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ortho_assessments" (
    "id" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "rangeOfMotionData" JSONB,
    "gaitDescription" TEXT,
    "jointStabilityFindings" TEXT,
    "specialTestsPerformed" TEXT,
    "findingsNotes" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ortho_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_items" (
    "id" TEXT NOT NULL,
    "sku" TEXT,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "manufacturer" TEXT,
    "unit" TEXT NOT NULL,
    "minimumStock" INTEGER NOT NULL DEFAULT 5,
    "sellingPrice" DECIMAL(12,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "implant_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_stock" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "implant_stock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_receipts" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "batchNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "unitCost" DECIMAL(12,2),
    "supplier" TEXT,
    "receivedById" TEXT,
    "notes" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "implant_receipts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_usage_records" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "theaterCaseId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "lotNumber" TEXT,
    "serialNumber" TEXT,
    "size" TEXT,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "implant_usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "implant_stock_alerts" (
    "id" TEXT NOT NULL,
    "implantItemId" TEXT NOT NULL,
    "alertType" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "implant_stock_alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ortho_assessments_encounterId_key" ON "ortho_assessments"("encounterId");

-- CreateIndex
CREATE UNIQUE INDEX "implant_items_sku_key" ON "implant_items"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "implant_stock_implantItemId_key" ON "implant_stock"("implantItemId");

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_investigationId_fkey" FOREIGN KEY ("investigationId") REFERENCES "investigations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fracture_records" ADD CONSTRAINT "fracture_records_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_therapistId_fkey" FOREIGN KEY ("therapistId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "physio_sessions" ADD CONSTRAINT "physio_sessions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ortho_assessments" ADD CONSTRAINT "ortho_assessments_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "encounters"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ortho_assessments" ADD CONSTRAINT "ortho_assessments_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_stock" ADD CONSTRAINT "implant_stock_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_receipts" ADD CONSTRAINT "implant_receipts_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_receipts" ADD CONSTRAINT "implant_receipts_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_theaterCaseId_fkey" FOREIGN KEY ("theaterCaseId") REFERENCES "theater_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_usage_records" ADD CONSTRAINT "implant_usage_records_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "implant_stock_alerts" ADD CONSTRAINT "implant_stock_alerts_implantItemId_fkey" FOREIGN KEY ("implantItemId") REFERENCES "implant_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

