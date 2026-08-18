-- AlterTable
ALTER TABLE "transfusion_requests" ADD COLUMN     "invoiceLineId" TEXT,
ADD COLUMN     "serviceId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "transfusion_requests_invoiceLineId_key" ON "transfusion_requests"("invoiceLineId");

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfusion_requests" ADD CONSTRAINT "transfusion_requests_invoiceLineId_fkey" FOREIGN KEY ("invoiceLineId") REFERENCES "invoice_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

