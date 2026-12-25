-- Fertility clinic: couples, semen analyses, treatment cycles and follicle scans.
CREATE TABLE "fertility_couples" (
    "id" TEXT NOT NULL,
    "femalePatientId" TEXT NOT NULL,
    "malePatientId" TEXT,
    "partnerName" TEXT,
    "infertilityType" TEXT,
    "durationYears" DOUBLE PRECISION,
    "diagnoses" JSONB,
    "femaleHistory" TEXT,
    "maleHistory" TEXT,
    "workup" JSONB,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "fertility_couples_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "semen_analyses" (
    "id" TEXT NOT NULL,
    "coupleId" TEXT,
    "patientId" TEXT,
    "collectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "abstinenceDays" DOUBLE PRECISION,
    "volumeMl" DOUBLE PRECISION,
    "concentrationMPerMl" DOUBLE PRECISION,
    "totalMotilityPct" DOUBLE PRECISION,
    "progressivePct" DOUBLE PRECISION,
    "morphologyNormalPct" DOUBLE PRECISION,
    "vitalityPct" DOUBLE PRECISION,
    "ph" DOUBLE PRECISION,
    "wbcMPerMl" DOUBLE PRECISION,
    "totalCount" DOUBLE PRECISION,
    "diagnosis" TEXT,
    "findings" JSONB,
    "notes" TEXT,
    "reportedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "semen_analyses_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "fertility_cycles" (
    "id" TEXT NOT NULL,
    "coupleId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "cycleStartDate" TIMESTAMP(3) NOT NULL,
    "protocol" TEXT,
    "medications" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "triggerAt" TIMESTAMP(3),
    "triggerDrug" TEXT,
    "procedureAt" TIMESTAMP(3),
    "oocytesRetrieved" INTEGER,
    "matureOocytes" INTEGER,
    "fertilised" INTEGER,
    "transferAt" TIMESTAMP(3),
    "embryosTransferred" INTEGER,
    "embryosFrozen" INTEGER,
    "betaHcg" DOUBLE PRECISION,
    "betaHcgAt" TIMESTAMP(3),
    "outcome" TEXT,
    "cancelReason" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "fertility_cycles_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "follicle_scans" (
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endometriumMm" DOUBLE PRECISION,
    "rightFollicles" JSONB,
    "leftFollicles" JSONB,
    "oestradiol" DOUBLE PRECISION,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "follicle_scans_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "fertility_couples_femalePatientId_idx" ON "fertility_couples"("femalePatientId");
CREATE INDEX "fertility_couples_status_idx" ON "fertility_couples"("status");
CREATE INDEX "semen_analyses_coupleId_idx" ON "semen_analyses"("coupleId");
CREATE INDEX "fertility_cycles_coupleId_idx" ON "fertility_cycles"("coupleId");
CREATE INDEX "follicle_scans_cycleId_scannedAt_idx" ON "follicle_scans"("cycleId", "scannedAt");
ALTER TABLE "fertility_couples" ADD CONSTRAINT "fertility_couples_femalePatientId_fkey" FOREIGN KEY ("femalePatientId") REFERENCES "patients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fertility_couples" ADD CONSTRAINT "fertility_couples_malePatientId_fkey" FOREIGN KEY ("malePatientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "fertility_couples" ADD CONSTRAINT "fertility_couples_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "semen_analyses" ADD CONSTRAINT "semen_analyses_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "fertility_couples"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "semen_analyses" ADD CONSTRAINT "semen_analyses_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "semen_analyses" ADD CONSTRAINT "semen_analyses_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fertility_cycles" ADD CONSTRAINT "fertility_cycles_coupleId_fkey" FOREIGN KEY ("coupleId") REFERENCES "fertility_couples"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "fertility_cycles" ADD CONSTRAINT "fertility_cycles_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "follicle_scans" ADD CONSTRAINT "follicle_scans_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "fertility_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "follicle_scans" ADD CONSTRAINT "follicle_scans_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
