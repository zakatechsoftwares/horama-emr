ALTER TABLE "encounters" ADD COLUMN "consultationLayout" TEXT;
ALTER TABLE "encounters" ADD COLUMN "paediatricHistory" JSONB;
ALTER TABLE "patients" ADD COLUMN "guardianPatientId" TEXT;
ALTER TABLE "patients" ADD CONSTRAINT "patients_guardianPatientId_fkey" FOREIGN KEY ("guardianPatientId") REFERENCES "patients"("id") ON DELETE SET NULL ON UPDATE CASCADE;
