-- 138: Per-hospital thumbprint consent switch for Cloud (off by default). One row per hospital,
-- written by the hospital's administrator through the Horama API. The thumbprints themselves stay
-- in procedure_consents.thumbprintImage, sealed (AES-256-GCM) with a per-hospital key derived on the
-- server from the platform secret CLOUD_EVIDENCE_MASTER_KEY; no key is stored in the database.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr."consent_capture_settings" (
    "hospital_id" UUID NOT NULL DEFAULT cloud_core.context_hospital(),
    "thumbprint_enabled" BOOLEAN NOT NULL DEFAULT false,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,

    CONSTRAINT "consent_capture_settings_pkey" PRIMARY KEY ("hospital_id"),
    FOREIGN KEY ("hospital_id") REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT
);

ALTER TABLE cloud_emr."consent_capture_settings" ADD CONSTRAINT "consent_capture_settings_updatedById_fkey" FOREIGN KEY ("hospital_id", "updatedById") REFERENCES cloud_emr."users"("hospital_id", "id") ON DELETE SET NULL ("updatedById") ON UPDATE RESTRICT;

ALTER TABLE cloud_emr."consent_capture_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr."consent_capture_settings" FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr."consent_capture_settings" FROM PUBLIC, zak_cloud_runtime, zak_cloud_control;
CREATE POLICY horama_api_tenant ON cloud_emr."consent_capture_settings" FOR ALL TO zak_horama_api USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE ON cloud_emr."consent_capture_settings" TO zak_horama_api;
COMMIT;
