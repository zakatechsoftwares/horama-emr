-- 137: Ward IV fluid rate log for Cloud (every start, drip-rate change and stop: old and new rate,
-- time, staff), matching Enterprise Prisma migration 20261222230000_iv_fluid_changes. Built like
-- every Horama table (see 135). Enterprise also back-fills rows for existing bags; Cloud starts the
-- log from this release (existing bags keep their started/stopped-by columns).
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr."iv_fluid_changes" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
    "id" TEXT NOT NULL,
    "administrationId" TEXT NOT NULL,
    "action" TEXT NOT NULL CHECK ("action" IN ('START','CHANGE','STOP')),
    "fromDropsPerMinute" INTEGER,
    "toDropsPerMinute" INTEGER,
    "reason" TEXT,
    "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedById" TEXT NOT NULL,

    CONSTRAINT "iv_fluid_changes_pkey" PRIMARY KEY ("id"),
    UNIQUE ("hospital_id", "id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);

CREATE INDEX "iv_fluid_changes_administrationId_changedAt_idx" ON cloud_emr."iv_fluid_changes"("hospital_id", "administrationId", "changedAt");

ALTER TABLE cloud_emr."iv_fluid_changes" ADD CONSTRAINT "iv_fluid_changes_administrationId_fkey" FOREIGN KEY ("hospital_id", "administrationId") REFERENCES cloud_emr."iv_fluid_administrations"("hospital_id", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."iv_fluid_changes" ADD CONSTRAINT "iv_fluid_changes_changedById_fkey" FOREIGN KEY ("hospital_id", "changedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."iv_fluid_changes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."iv_fluid_changes" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."iv_fluid_changes" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."iv_fluid_changes" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_emr."iv_fluid_changes" TO zak_horama_api;
COMMIT;
