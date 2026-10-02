-- AlterTable
ALTER TABLE "investigations" ADD COLUMN "labResultNo" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "investigations_labResultNo_key" ON "investigations"("labResultNo");
