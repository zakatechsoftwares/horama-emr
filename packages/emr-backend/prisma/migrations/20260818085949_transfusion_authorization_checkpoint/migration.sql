-- AlterEnum
ALTER TYPE "TransfusionRequestStatus" ADD VALUE 'AWAITING_AUTHORIZATION' BEFORE 'READY';

-- AlterTable
ALTER TABLE "transfusion_requests" ADD COLUMN "authorizedById" TEXT;
ALTER TABLE "transfusion_requests" ADD COLUMN "authorizedAt" TIMESTAMP(3);
ALTER TABLE "transfusion_requests" ADD COLUMN "authorizationNotes" TEXT;

-- AlterTable
ALTER TABLE "transfusion_records" ADD COLUMN "witnessedById" TEXT;
ALTER TABLE "transfusion_records" ADD COLUMN "witnessedAt" TIMESTAMP(3);
ALTER TABLE "transfusion_records" ADD COLUMN "patientIdConfirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "transfusion_records" ADD COLUMN "unitNumberConfirmed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "transfusion_records" ADD COLUMN "compatibilityConfirmed" BOOLEAN NOT NULL DEFAULT false;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_authorizedById_fkey" FOREIGN KEY ("authorizedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_records" ADD CONSTRAINT "transfusion_records_witnessedById_fkey" FOREIGN KEY ("witnessedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
