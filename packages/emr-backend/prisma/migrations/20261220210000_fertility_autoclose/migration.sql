-- Fertility records: when and why a record closed (doctor, antenatal booking, delivery, 12 months inactive).
ALTER TABLE "fertility_couples" ADD COLUMN "closedAt" TIMESTAMP(3);
ALTER TABLE "fertility_couples" ADD COLUMN "closeReason" TEXT;
