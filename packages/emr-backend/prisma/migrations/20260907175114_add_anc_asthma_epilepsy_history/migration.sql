-- AlterTable
ALTER TABLE "anc_medical_history" ADD COLUMN IF NOT EXISTS "asthma" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "anc_medical_history" ADD COLUMN IF NOT EXISTS "asthmaDetails" TEXT;
ALTER TABLE "anc_medical_history" ADD COLUMN IF NOT EXISTS "epilepsy" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "anc_medical_history" ADD COLUMN IF NOT EXISTS "epilepsyDetails" TEXT;
