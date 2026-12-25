-- 134: Fertility clinic and ENT clinic for Cloud (owner decision, 20 Dec 2026: Fertility on Premium,
-- ENT on Standard; the plan gate is in packages/emr-backend/src/lib/planModules.ts). Same columns as the
-- Enterprise Prisma migrations 20261220180000_fertility, 20261220200000_ent and
-- 20261220210000_fertility_autoclose, built the way cloud/scripts/generate-tenant-schema.cjs builds
-- every Horama table: a hospital_id stamped from the connection, (hospital_id, id) keys, foreign keys
-- that include hospital_id, and forced row-level security limiting the Horama API role to its hospital.
-- ICU / HDU and dialysis are Enterprise only and have no Cloud tables.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr."fertility_couples" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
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
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "fertility_couples_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);
CREATE TABLE cloud_emr."semen_analyses" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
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
    CONSTRAINT "semen_analyses_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);
CREATE TABLE cloud_emr."fertility_cycles" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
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
    CONSTRAINT "fertility_cycles_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);
CREATE TABLE cloud_emr."follicle_scans" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
    "id" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endometriumMm" DOUBLE PRECISION,
    "rightFollicles" JSONB,
    "leftFollicles" JSONB,
    "oestradiol" DOUBLE PRECISION,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "follicle_scans_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);
CREATE INDEX "fertility_couples_femalePatientId_idx" ON cloud_emr."fertility_couples"("hospital_id", "femalePatientId");
CREATE INDEX "fertility_couples_status_idx" ON cloud_emr."fertility_couples"("hospital_id", "status");
CREATE INDEX "semen_analyses_coupleId_idx" ON cloud_emr."semen_analyses"("hospital_id", "coupleId");
CREATE INDEX "fertility_cycles_coupleId_idx" ON cloud_emr."fertility_cycles"("hospital_id", "coupleId");
CREATE INDEX "follicle_scans_cycleId_scannedAt_idx" ON cloud_emr."follicle_scans"("hospital_id", "cycleId", "scannedAt");
ALTER TABLE cloud_emr."fertility_couples" ADD CONSTRAINT "fertility_couples_femalePatientId_fkey" FOREIGN KEY ("hospital_id", "femalePatientId") REFERENCES cloud_emr."patients"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."fertility_couples" ADD CONSTRAINT "fertility_couples_malePatientId_fkey" FOREIGN KEY ("hospital_id", "malePatientId") REFERENCES cloud_emr."patients"("hospital_id", "id") ON DELETE SET NULL ("malePatientId") ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."fertility_couples" ADD CONSTRAINT "fertility_couples_createdById_fkey" FOREIGN KEY ("hospital_id", "createdById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."semen_analyses" ADD CONSTRAINT "semen_analyses_coupleId_fkey" FOREIGN KEY ("hospital_id", "coupleId") REFERENCES cloud_emr."fertility_couples"("hospital_id", "id") ON DELETE SET NULL ("coupleId") ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."semen_analyses" ADD CONSTRAINT "semen_analyses_patientId_fkey" FOREIGN KEY ("hospital_id", "patientId") REFERENCES cloud_emr."patients"("hospital_id", "id") ON DELETE SET NULL ("patientId") ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."semen_analyses" ADD CONSTRAINT "semen_analyses_reportedById_fkey" FOREIGN KEY ("hospital_id", "reportedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."fertility_cycles" ADD CONSTRAINT "fertility_cycles_coupleId_fkey" FOREIGN KEY ("hospital_id", "coupleId") REFERENCES cloud_emr."fertility_couples"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."fertility_cycles" ADD CONSTRAINT "fertility_cycles_createdById_fkey" FOREIGN KEY ("hospital_id", "createdById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."follicle_scans" ADD CONSTRAINT "follicle_scans_cycleId_fkey" FOREIGN KEY ("hospital_id", "cycleId") REFERENCES cloud_emr."fertility_cycles"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."follicle_scans" ADD CONSTRAINT "follicle_scans_recordedById_fkey" FOREIGN KEY ("hospital_id", "recordedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE TABLE cloud_emr."ent_assessments" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "complaint" TEXT,
    "history" TEXT,
    "ears" JSONB,
    "nose" JSONB,
    "throat" JSONB,
    "neck" JSONB,
    "diagnosis" TEXT,
    "plan" TEXT,
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "ent_assessments_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);
CREATE TABLE cloud_emr."audiograms" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "testedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rightAir" JSONB,
    "rightBone" JSONB,
    "leftAir" JSONB,
    "leftBone" JSONB,
    "tympRight" TEXT,
    "tympLeft" TEXT,
    "rightPta" DOUBLE PRECISION,
    "leftPta" DOUBLE PRECISION,
    "betterEarGrade" TEXT,
    "summary" JSONB,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    CONSTRAINT "audiograms_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);
CREATE TABLE cloud_emr."ent_procedures" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "performedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procedure" TEXT NOT NULL,
    "side" TEXT,
    "anaesthesia" TEXT,
    "findings" TEXT,
    "complications" TEXT,
    "notes" TEXT,
    "serviceId" TEXT,
    "invoiceLineId" TEXT,
    "billingNote" TEXT,
    "performedById" TEXT NOT NULL,
    CONSTRAINT "ent_procedures_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);
CREATE INDEX "ent_assessments_patientId_assessedAt_idx" ON cloud_emr."ent_assessments"("hospital_id", "patientId", "assessedAt");
CREATE INDEX "audiograms_patientId_testedAt_idx" ON cloud_emr."audiograms"("hospital_id", "patientId", "testedAt");
CREATE INDEX "ent_procedures_patientId_performedAt_idx" ON cloud_emr."ent_procedures"("hospital_id", "patientId", "performedAt");
ALTER TABLE cloud_emr."ent_assessments" ADD CONSTRAINT "ent_assessments_patientId_fkey" FOREIGN KEY ("hospital_id", "patientId") REFERENCES cloud_emr."patients"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."ent_assessments" ADD CONSTRAINT "ent_assessments_recordedById_fkey" FOREIGN KEY ("hospital_id", "recordedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."audiograms" ADD CONSTRAINT "audiograms_patientId_fkey" FOREIGN KEY ("hospital_id", "patientId") REFERENCES cloud_emr."patients"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."audiograms" ADD CONSTRAINT "audiograms_recordedById_fkey" FOREIGN KEY ("hospital_id", "recordedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."ent_procedures" ADD CONSTRAINT "ent_procedures_patientId_fkey" FOREIGN KEY ("hospital_id", "patientId") REFERENCES cloud_emr."patients"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr."ent_procedures" ADD CONSTRAINT "ent_procedures_performedById_fkey" FOREIGN KEY ("hospital_id", "performedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."fertility_couples" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."fertility_couples" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."fertility_couples" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."fertility_couples" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."fertility_couples" TO zak_horama_api;
ALTER TABLE cloud_emr."semen_analyses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."semen_analyses" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."semen_analyses" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."semen_analyses" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."semen_analyses" TO zak_horama_api;
ALTER TABLE cloud_emr."fertility_cycles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."fertility_cycles" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."fertility_cycles" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."fertility_cycles" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."fertility_cycles" TO zak_horama_api;
ALTER TABLE cloud_emr."follicle_scans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."follicle_scans" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."follicle_scans" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."follicle_scans" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."follicle_scans" TO zak_horama_api;
ALTER TABLE cloud_emr."ent_assessments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."ent_assessments" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."ent_assessments" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."ent_assessments" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."ent_assessments" TO zak_horama_api;
ALTER TABLE cloud_emr."audiograms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."audiograms" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."audiograms" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."audiograms" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."audiograms" TO zak_horama_api;
ALTER TABLE cloud_emr."ent_procedures" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."ent_procedures" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."ent_procedures" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."ent_procedures" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."ent_procedures" TO zak_horama_api;
COMMIT;
