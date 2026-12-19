-- MEOWS (Modified Early Obstetric Warning Score): consciousness on the AVPU scale for
-- women who are pregnant or up to 42 days after birth. Nullable; no existing rows change.
ALTER TABLE "vital_signs" ADD COLUMN "avpu" TEXT;
ALTER TABLE "inpatient_vitals" ADD COLUMN "avpu" TEXT;
