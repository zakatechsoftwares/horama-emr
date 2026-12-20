-- Dialysis module: patient profiles, machines, sessions and intradialytic observations.
CREATE TABLE "dialysis_profiles" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "modality" TEXT NOT NULL DEFAULT 'Haemodialysis',
    "indication" TEXT,
    "dryWeightKg" DOUBLE PRECISION,
    "accessType" TEXT,
    "accessSite" TEXT,
    "accessCreatedAt" TIMESTAMP(3),
    "hbsAg" TEXT NOT NULL DEFAULT 'Unknown',
    "hcv" TEXT NOT NULL DEFAULT 'Unknown',
    "hiv" TEXT NOT NULL DEFAULT 'Unknown',
    "virologyDate" TIMESTAMP(3),
    "sessionsPerWeek" INTEGER,
    "durationHours" DOUBLE PRECISION,
    "bloodFlow" INTEGER,
    "dialysateFlow" INTEGER,
    "dialyser" TEXT,
    "anticoagulation" TEXT,
    "heparinDose" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "dialysis_profiles_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "dialysis_machines" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isolation" TEXT NOT NULL DEFAULT 'None',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dialysis_machines_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "dialysis_sessions" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "admissionId" TEXT,
    "machineId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "startedById" TEXT NOT NULL,
    "endedById" TEXT,
    "durationHours" DOUBLE PRECISION,
    "bloodFlow" INTEGER,
    "dialysateFlow" INTEGER,
    "dialyser" TEXT,
    "anticoagulation" TEXT,
    "ufGoalMl" INTEGER,
    "preWeightKg" DOUBLE PRECISION,
    "preSystolic" INTEGER,
    "preDiastolic" INTEGER,
    "prePulse" INTEGER,
    "preTemperature" DOUBLE PRECISION,
    "accessCheck" TEXT,
    "postWeightKg" DOUBLE PRECISION,
    "postSystolic" INTEGER,
    "postDiastolic" INTEGER,
    "postPulse" INTEGER,
    "ufAchievedMl" INTEGER,
    "preUrea" DOUBLE PRECISION,
    "postUrea" DOUBLE PRECISION,
    "urr" DOUBLE PRECISION,
    "ktv" DOUBLE PRECISION,
    "complications" JSONB,
    "notes" TEXT,
    "serviceId" TEXT,
    "invoiceLineId" TEXT,
    "billingNote" TEXT,
    CONSTRAINT "dialysis_sessions_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "dialysis_observations" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "recordedById" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "systolic" INTEGER,
    "diastolic" INTEGER,
    "pulse" INTEGER,
    "temperature" DOUBLE PRECISION,
    "bloodFlow" INTEGER,
    "venousPressure" INTEGER,
    "arterialPressure" INTEGER,
    "tmp" INTEGER,
    "ufRemovedMl" INTEGER,
    "symptoms" JSONB,
    "notes" TEXT,
    CONSTRAINT "dialysis_observations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "dialysis_profiles_patientId_key" ON "dialysis_profiles"("patientId");
CREATE UNIQUE INDEX "dialysis_machines_name_key" ON "dialysis_machines"("name");
CREATE INDEX "dialysis_sessions_patientId_startedAt_idx" ON "dialysis_sessions"("patientId", "startedAt");
CREATE INDEX "dialysis_sessions_status_idx" ON "dialysis_sessions"("status");
CREATE INDEX "dialysis_observations_sessionId_recordedAt_idx" ON "dialysis_observations"("sessionId", "recordedAt");
ALTER TABLE "dialysis_profiles" ADD CONSTRAINT "dialysis_profiles_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dialysis_profiles" ADD CONSTRAINT "dialysis_profiles_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dialysis_sessions" ADD CONSTRAINT "dialysis_sessions_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dialysis_sessions" ADD CONSTRAINT "dialysis_sessions_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "admissions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dialysis_sessions" ADD CONSTRAINT "dialysis_sessions_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "dialysis_machines"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dialysis_sessions" ADD CONSTRAINT "dialysis_sessions_startedById_fkey" FOREIGN KEY ("startedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dialysis_sessions" ADD CONSTRAINT "dialysis_sessions_endedById_fkey" FOREIGN KEY ("endedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "dialysis_observations" ADD CONSTRAINT "dialysis_observations_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "dialysis_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "dialysis_observations" ADD CONSTRAINT "dialysis_observations_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
