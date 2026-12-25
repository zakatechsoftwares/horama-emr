-- 135: IV fluid administration tracking for Cloud (bag hung, drops per minute, stopped), matching
-- Enterprise Prisma migration 20261220180000_add_iv_fluid_administration (commit f0be75e). Built like
-- every Horama table (see 134): hospital_id from the connection, (hospital_id, id) keys, hospital-scoped
-- foreign keys, forced row-level security for the Horama API role. The routes sit under /inpatient,
-- already Standard and above in planModules.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr."iv_fluid_administrations" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
    "id" TEXT NOT NULL,
    "admissionId" TEXT NOT NULL,
    "prescriptionLineId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedById" TEXT NOT NULL,
    "dropsPerMinute" INTEGER,
    "volumeMl" DOUBLE PRECISION,
    "stoppedAt" TIMESTAMP(3),
    "stoppedById" TEXT,
    "notes" TEXT,

    CONSTRAINT "iv_fluid_administrations_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);

CREATE INDEX "iv_fluid_administrations_admissionId_idx" ON cloud_emr."iv_fluid_administrations"("hospital_id", "admissionId");

CREATE INDEX "iv_fluid_administrations_prescriptionLineId_idx" ON cloud_emr."iv_fluid_administrations"("hospital_id", "prescriptionLineId");

ALTER TABLE cloud_emr."iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_admissionId_fkey" FOREIGN KEY ("hospital_id", "admissionId") REFERENCES cloud_emr."admissions"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_prescriptionLineId_fkey" FOREIGN KEY ("hospital_id", "prescriptionLineId") REFERENCES cloud_emr."prescription_lines"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_startedById_fkey" FOREIGN KEY ("hospital_id", "startedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."iv_fluid_administrations" ADD CONSTRAINT "iv_fluid_administrations_stoppedById_fkey" FOREIGN KEY ("hospital_id", "stoppedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE SET NULL ("stoppedById") ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."iv_fluid_administrations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."iv_fluid_administrations" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."iv_fluid_administrations" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."iv_fluid_administrations" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."iv_fluid_administrations" TO zak_horama_api;
COMMIT;
