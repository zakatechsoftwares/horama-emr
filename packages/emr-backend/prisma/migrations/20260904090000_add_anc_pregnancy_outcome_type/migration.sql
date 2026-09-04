-- AlterTable
ALTER TABLE "anc_previous_pregnancies" ADD COLUMN IF NOT EXISTS "outcomeType" TEXT;
ALTER TABLE "anc_previous_pregnancies" ADD COLUMN IF NOT EXISTS "managementDetails" TEXT;
