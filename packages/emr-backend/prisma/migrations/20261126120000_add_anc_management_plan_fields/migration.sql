-- AlterTable
ALTER TABLE "anc_primary_assessments" ADD COLUMN     "managementPlan" TEXT;

-- AlterTable
ALTER TABLE "anc_followup_visits" ADD COLUMN     "managementPlan" TEXT;

-- AlterTable
ALTER TABLE "anc_pelvic_assessments" ADD COLUMN     "postnatalManagementPlan" TEXT;
