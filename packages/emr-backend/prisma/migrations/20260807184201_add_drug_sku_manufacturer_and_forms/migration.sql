-- AlterEnum
ALTER TYPE "DrugForm" ADD VALUE 'IV_FLUID';
ALTER TYPE "DrugForm" ADD VALUE 'SACHET';

-- AlterTable
ALTER TABLE "drug_items" ADD COLUMN "sku" TEXT,
ADD COLUMN "manufacturer" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "drug_items_sku_key" ON "drug_items"("sku");
