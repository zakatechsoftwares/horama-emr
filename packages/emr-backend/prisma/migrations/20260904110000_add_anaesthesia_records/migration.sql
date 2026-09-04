-- CreateEnum
CREATE TYPE "AnaesthesiaEventType" AS ENUM ('MEDICATION', 'FLUID', 'BLOOD_PRODUCT', 'COMPLICATION', 'NOTE');

-- CreateTable
CREATE TABLE "anaesthesia_records" (
    "id" TEXT NOT NULL,
    "theaterCaseId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "anaesthetistId" TEXT,
    "asaGrade" TEXT,
    "anaesthesiaTechnique" TEXT,
    "airwayDevice" TEXT,
    "airwayDetails" TEXT,
    "monitorsUsed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "positioning" TEXT,
    "preOpAssessmentNotes" TEXT,
    "anaesthesiaStartTime" TIMESTAMP(3),
    "inductionTime" TIMESTAMP(3),
    "procedureStartTime" TIMESTAMP(3),
    "procedureEndTime" TIMESTAMP(3),
    "reversalTime" TIMESTAMP(3),
    "extubationTime" TIMESTAMP(3),
    "anaesthesiaEndTime" TIMESTAMP(3),
    "totalFluidsMl" INTEGER,
    "totalBloodLossMl" INTEGER,
    "urineOutputMl" INTEGER,
    "complications" TEXT,
    "postOpInstructions" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "anaesthesia_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anaesthesia_observations" (
    "id" TEXT NOT NULL,
    "anaesthesiaRecordId" TEXT NOT NULL,
    "observationTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedById" TEXT NOT NULL,
    "systolicBp" INTEGER,
    "diastolicBp" INTEGER,
    "meanArterialPressure" INTEGER,
    "pulseBpm" INTEGER,
    "spo2" DOUBLE PRECISION,
    "etco2" DOUBLE PRECISION,
    "respiratoryRate" INTEGER,
    "temperatureC" DECIMAL(4,1),
    "fio2Percent" DOUBLE PRECISION,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anaesthesia_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anaesthesia_events" (
    "id" TEXT NOT NULL,
    "anaesthesiaRecordId" TEXT NOT NULL,
    "eventTime" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" "AnaesthesiaEventType" NOT NULL,
    "description" TEXT NOT NULL,
    "doseOrVolume" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anaesthesia_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "anaesthesia_records_theaterCaseId_key" ON "anaesthesia_records"("theaterCaseId");

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_theaterCaseId_fkey" FOREIGN KEY ("theaterCaseId") REFERENCES "theater_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_anaesthetistId_fkey" FOREIGN KEY ("anaesthetistId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_records" ADD CONSTRAINT "anaesthesia_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_observations" ADD CONSTRAINT "anaesthesia_observations_anaesthesiaRecordId_fkey" FOREIGN KEY ("anaesthesiaRecordId") REFERENCES "anaesthesia_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_observations" ADD CONSTRAINT "anaesthesia_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_events" ADD CONSTRAINT "anaesthesia_events_anaesthesiaRecordId_fkey" FOREIGN KEY ("anaesthesiaRecordId") REFERENCES "anaesthesia_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anaesthesia_events" ADD CONSTRAINT "anaesthesia_events_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
