ALTER TABLE "drug_items" ADD COLUMN "paedDoseMgPerKg" DOUBLE PRECISION;
ALTER TABLE "drug_items" ADD COLUMN "paedMaxDoseMg" DOUBLE PRECISION;
ALTER TABLE "prescription_lines" ADD COLUMN "weightKgUsed" DOUBLE PRECISION;
ALTER TABLE "prescription_lines" ADD COLUMN "doseMgPerKg" DOUBLE PRECISION;
ALTER TABLE "prescription_lines" ADD COLUMN "doseOverrideReason" TEXT;
