-- ICU / HDU module: critical-care stays, hourly chart, infusions and SOFA scores.
CREATE TABLE "icu_stays" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "reason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedById" TEXT NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endedById" TEXT,
    "outcome" TEXT,
    CONSTRAINT "icu_stays_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "icu_observations" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "heartRate" INTEGER,
    "bloodPressureSystolic" INTEGER,
    "bloodPressureDiastolic" INTEGER,
    "respiratoryRate" INTEGER,
    "spo2" DOUBLE PRECISION,
    "temperature" DOUBLE PRECISION,
    "cvp" DOUBLE PRECISION,
    "gcsEye" INTEGER,
    "gcsVerbal" TEXT,
    "gcsMotor" INTEGER,
    "gcsTotal" INTEGER,
    "pupils" TEXT,
    "rass" INTEGER,
    "painScore" INTEGER,
    "oxygenDevice" TEXT,
    "fio2" INTEGER,
    "oxygenFlowLMin" DOUBLE PRECISION,
    "ventMode" TEXT,
    "peep" DOUBLE PRECISION,
    "tidalVolumeMl" INTEGER,
    "setRate" INTEGER,
    "peakPressure" DOUBLE PRECISION,
    "ivIntakeMl" DOUBLE PRECISION,
    "enteralIntakeMl" DOUBLE PRECISION,
    "oralIntakeMl" DOUBLE PRECISION,
    "urineMl" DOUBLE PRECISION,
    "drainMl" DOUBLE PRECISION,
    "ngMl" DOUBLE PRECISION,
    "otherOutputMl" DOUBLE PRECISION,
    "bloodGlucose" DOUBLE PRECISION,
    "notes" TEXT,
    CONSTRAINT "icu_observations_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "icu_infusions" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "drug" TEXT NOT NULL,
    "concentration" TEXT,
    "rateMlHr" DOUBLE PRECISION,
    "dose" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedById" TEXT NOT NULL,
    "stoppedAt" TIMESTAMP(3),
    "notes" TEXT,
    CONSTRAINT "icu_infusions_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "icu_sofa_scores" (
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pao2Fio2" DOUBLE PRECISION,
    "respiratorySupport" BOOLEAN,
    "plateletsK" DOUBLE PRECISION,
    "bilirubinUmolL" DOUBLE PRECISION,
    "cardiovascular" INTEGER,
    "gcs" INTEGER,
    "creatinineUmolL" DOUBLE PRECISION,
    "urineMl24h" DOUBLE PRECISION,
    "total" INTEGER NOT NULL,
    "breakdown" JSONB NOT NULL,
    CONSTRAINT "icu_sofa_scores_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "icu_stays_admissionId_idx" ON "icu_stays"("admissionId");
CREATE INDEX "icu_stays_endedAt_idx" ON "icu_stays"("endedAt");
CREATE INDEX "icu_observations_admissionId_recordedAt_idx" ON "icu_observations"("admissionId", "recordedAt");
CREATE INDEX "icu_infusions_admissionId_idx" ON "icu_infusions"("admissionId");
CREATE INDEX "icu_sofa_scores_admissionId_assessedAt_idx" ON "icu_sofa_scores"("admissionId", "assessedAt");
ALTER TABLE "icu_stays" ADD CONSTRAINT "icu_stays_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "icu_stays" ADD CONSTRAINT "icu_stays_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "icu_stays" ADD CONSTRAINT "icu_stays_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "icu_observations" ADD CONSTRAINT "icu_observations_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "icu_observations" ADD CONSTRAINT "icu_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "icu_infusions" ADD CONSTRAINT "icu_infusions_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "icu_infusions" ADD CONSTRAINT "icu_infusions_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "icu_sofa_scores" ADD CONSTRAINT "icu_sofa_scores_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "icu_sofa_scores" ADD CONSTRAINT "icu_sofa_scores_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
