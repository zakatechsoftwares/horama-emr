-- 133: MEOWS consciousness (AVPU) on triage and inpatient vitals, matching Enterprise Prisma
-- migration 20261220090000_meows_avpu. Nullable; existing rows unchanged. The Horama API role
-- already has table-level SELECT/INSERT/UPDATE on both tables, so no grant change is needed.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.vital_signs ADD COLUMN IF NOT EXISTS avpu text CHECK (avpu IS NULL OR avpu IN ('A','V','P','U'));
ALTER TABLE cloud_emr.inpatient_vitals ADD COLUMN IF NOT EXISTS avpu text CHECK (avpu IS NULL OR avpu IN ('A','V','P','U'));
COMMIT;
