-- CreateEnum
CREATE TYPE "AncBillingPlan" AS ENUM ('PAY_AS_YOU_GO', 'ALL_INCLUSIVE');

-- AlterTable
ALTER TABLE "anc_bookings" ADD COLUMN "billingPlan" "AncBillingPlan" NOT NULL DEFAULT 'PAY_AS_YOU_GO';

-- AlterTable
ALTER TABLE "encounters" ADD COLUMN "ancServiceId" TEXT;
ALTER TABLE "encounters" ADD COLUMN "ancBundleCovered" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "anc_primary_assessments" ADD COLUMN "billingEncounterId" TEXT;

-- AlterTable
ALTER TABLE "anc_pelvic_assessments" ADD COLUMN "postnatalBillingEncounterId" TEXT;

-- AddForeignKey
ALTER TABLE "encounters" ADD CONSTRAINT "encounters_ancServiceId_fkey" FOREIGN KEY ("ancServiceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;
