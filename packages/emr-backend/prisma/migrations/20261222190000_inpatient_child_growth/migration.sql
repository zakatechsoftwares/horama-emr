-- Ward vitals for children: weight, length/height and MUAC (for the WHO weight-for-length z-score).
ALTER TABLE "inpatient_vitals" ADD COLUMN IF NOT EXISTS "weight" DOUBLE PRECISION;
ALTER TABLE "inpatient_vitals" ADD COLUMN IF NOT EXISTS "height" DOUBLE PRECISION;
ALTER TABLE "inpatient_vitals" ADD COLUMN IF NOT EXISTS "muac" DOUBLE PRECISION;
