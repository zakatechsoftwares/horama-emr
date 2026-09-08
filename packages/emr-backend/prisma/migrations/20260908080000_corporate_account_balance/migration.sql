-- AlterTable
ALTER TABLE "corporate_organizations" ADD COLUMN "accountBalance" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "corporate_transactions" ADD COLUMN "notes" TEXT;
ALTER TABLE "corporate_transactions" ADD COLUMN "processedById" TEXT;

-- AddForeignKey
ALTER TABLE "corporate_transactions" ADD CONSTRAINT "corporate_transactions_processedById_fkey" FOREIGN KEY ("processedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
