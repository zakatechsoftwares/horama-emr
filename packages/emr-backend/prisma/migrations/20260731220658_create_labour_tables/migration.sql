-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'LABOUR_UPDATE';

-- CreateTable
CREATE TABLE "labour_records" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "ancBookingId" TEXT,
    "admissionId" TEXT,
    "name" VARCHAR(200) NOT NULL,
    "parity" VARCHAR(20) NOT NULL,
    "labourOnsetTime" TIMESTAMP(3) NOT NULL,
    "labourOnsetType" VARCHAR(50) NOT NULL,
    "activeLabourDiagnosisTime" TIMESTAMP(3) NOT NULL,
    "romDate" DATE,
    "romTime" TIME,
    "romType" VARCHAR(50),
    "riskFactors" TEXT,
    "guideNumber" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "deliveryTime" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "attendingMidwifeId" TEXT,
    "attendingDoctorId" TEXT,
    "wardBed" VARCHAR(50),
    "previousWardId" TEXT,
    "previousBedId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "labour_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_observations" (
    "id" TEXT NOT NULL,
    "labourRecordId" TEXT NOT NULL,
    "observationTime" TIMESTAMP(3) NOT NULL,
    "hourNumber" INTEGER NOT NULL,
    "recordedById" TEXT NOT NULL,
    "initials" VARCHAR(10) NOT NULL,
    "cervicalDilatationCm" INTEGER,
    "stage" VARCHAR(20),
    "pushingBegun" BOOLEAN,
    "fetalDescent" INTEGER,
    "fhrBaseline" INTEGER,
    "fhrDeceleration" VARCHAR(20),
    "amnioticFluid" VARCHAR(20),
    "fetalPosition" VARCHAR(20),
    "caput" VARCHAR(20),
    "moulding" VARCHAR(20),
    "contractionsPer10Min" INTEGER,
    "contractionDurationSec" INTEGER,
    "pulseBpm" INTEGER,
    "systolicBp" INTEGER,
    "diastolicBp" INTEGER,
    "temperatureC" DECIMAL(4,1),
    "urineProtein" VARCHAR(20),
    "urineAcetone" VARCHAR(20),
    "oxytocinUnitsPerLitre" INTEGER,
    "oxytocinDropsPerMin" INTEGER,
    "medicine" TEXT,
    "ivFluids" TEXT,
    "birthCompanion" VARCHAR(10),
    "painRelief" VARCHAR(10),
    "oralFluids" VARCHAR(10),
    "posture" VARCHAR(20),
    "alertsTriggered" JSONB,
    "alertActioned" BOOLEAN NOT NULL DEFAULT false,
    "alertActionNotes" TEXT,
    "alertActionedById" TEXT,
    "alertActionedAt" TIMESTAMP(3),

    CONSTRAINT "labour_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_delivery_outcome" (
    "id" TEXT NOT NULL,
    "labourRecordId" TEXT NOT NULL,
    "deliveryDatetime" TIMESTAMP(3) NOT NULL,
    "modeOfDelivery" VARCHAR(100) NOT NULL,
    "indication" TEXT,
    "deliveredById" TEXT NOT NULL,
    "secondStageDurationMin" INTEGER,
    "thirdStageManagement" TEXT,
    "placentaDeliveryTime" TIMESTAMP(3),
    "bloodLossMl" INTEGER,
    "perineum" TEXT,
    "complications" TEXT,
    "babyPatientId" TEXT,
    "babyBirthWeightG" DECIMAL(6,2),
    "babySex" VARCHAR(10),
    "babyApgar1Min" INTEGER,
    "babyApgar5Min" INTEGER,
    "babyApgar10Min" INTEGER,
    "babyResuscitation" BOOLEAN,
    "babyOutcome" VARCHAR(100) NOT NULL,
    "immediatePostnatalBp" VARCHAR(20),
    "immediatePostnatalPulse" INTEGER,
    "notes" TEXT,

    CONSTRAINT "labour_delivery_outcome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labour_alerts_log" (
    "id" TEXT NOT NULL,
    "labourRecordId" TEXT NOT NULL,
    "observationId" TEXT NOT NULL,
    "alertCode" VARCHAR(50) NOT NULL,
    "alertDescription" TEXT NOT NULL,
    "parameter" VARCHAR(100) NOT NULL,
    "observedValue" VARCHAR(50) NOT NULL,
    "alertThreshold" VARCHAR(100) NOT NULL,
    "triggeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedById" TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "actionTaken" TEXT,
    "escalatedToDoctor" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "labour_alerts_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "labour_delivery_outcome_babyPatientId_key" ON "labour_delivery_outcome"("babyPatientId");

-- AddForeignKey
-- Note: ancBookingId intentionally has no FK constraint yet — the anc_bookings
-- table does not exist in this database (separate, unmigrated ANC module).
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_attendingMidwifeId_fkey" FOREIGN KEY ("attendingMidwifeId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_records" ADD CONSTRAINT "labour_records_attendingDoctorId_fkey" FOREIGN KEY ("attendingDoctorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_observations" ADD CONSTRAINT "labour_observations_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_observations" ADD CONSTRAINT "labour_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_delivery_outcome" ADD CONSTRAINT "labour_delivery_outcome_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_delivery_outcome" ADD CONSTRAINT "labour_delivery_outcome_deliveredById_fkey" FOREIGN KEY ("deliveredById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_delivery_outcome" ADD CONSTRAINT "labour_delivery_outcome_babyPatientId_fkey" FOREIGN KEY ("babyPatientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_alerts_log" ADD CONSTRAINT "labour_alerts_log_labourRecordId_fkey" FOREIGN KEY ("labourRecordId") REFERENCES "labour_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_alerts_log" ADD CONSTRAINT "labour_alerts_log_observationId_fkey" FOREIGN KEY ("observationId") REFERENCES "labour_observations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labour_alerts_log" ADD CONSTRAINT "labour_alerts_log_acknowledgedById_fkey" FOREIGN KEY ("acknowledgedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
