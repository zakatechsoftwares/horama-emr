-- 136: Children's growth on inpatient (ward) vitals: weight, length/height and MUAC, matching
-- Enterprise Prisma migration 20261222190000_inpatient_child_growth. Nullable; existing rows
-- unchanged. The Horama API role already has table-level SELECT/INSERT/UPDATE on
-- inpatient_vitals, so no grant change is needed.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.inpatient_vitals ADD COLUMN IF NOT EXISTS weight double precision CHECK (weight IS NULL OR (weight >= 0.3 AND weight <= 300));
ALTER TABLE cloud_emr.inpatient_vitals ADD COLUMN IF NOT EXISTS height double precision CHECK (height IS NULL OR (height >= 20 AND height <= 250));
ALTER TABLE cloud_emr.inpatient_vitals ADD COLUMN IF NOT EXISTS muac double precision CHECK (muac IS NULL OR (muac >= 5 AND muac <= 60));
COMMIT;
