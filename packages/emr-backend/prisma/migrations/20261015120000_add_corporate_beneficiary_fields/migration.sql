-- AlterTable
ALTER TABLE "patients" ADD COLUMN "corporateRelationship" TEXT,
ADD COLUMN "corporateStaffName" TEXT,
ADD COLUMN "corporateCostCenter" TEXT;

-- AlterTable
ALTER TABLE "corporate_organizations" ADD COLUMN "invoiceFormat" TEXT NOT NULL DEFAULT 'STANDARD';
