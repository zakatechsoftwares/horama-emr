-- AlterTable
ALTER TABLE "anc_previous_pregnancies" ADD COLUMN IF NOT EXISTS "babies" JSONB;
