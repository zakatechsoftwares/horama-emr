-- CreateTable
CREATE TABLE "stock_disposals" (
    "id" TEXT NOT NULL,
    "drugItemId" TEXT NOT NULL,
    "stockReceiptId" TEXT,
    "batchNumber" TEXT,
    "expiryDate" TIMESTAMP(3),
    "quantity" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "disposedById" TEXT NOT NULL,
    "disposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_disposals_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "stock_disposals" ADD CONSTRAINT "stock_disposals_drugItemId_fkey" FOREIGN KEY ("drugItemId") REFERENCES "drug_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_disposals" ADD CONSTRAINT "stock_disposals_disposedById_fkey" FOREIGN KEY ("disposedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
