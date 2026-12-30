-- Paystack TEST payments for the sample hospital: one encrypted Test Secret Key and the payment links made with it.
CREATE TABLE "paystack_settings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "encryptedKey" TEXT NOT NULL,
    "keyHint" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedById" TEXT,
    CONSTRAINT "paystack_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "paystack_settings_single" CHECK ("id" = 'default')
);

CREATE TABLE "paystack_transactions" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "authorizationUrl" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "paystack_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "paystack_transactions_status" CHECK ("status" IN ('PENDING','PAID','CANCELLED','FAILED'))
);
CREATE UNIQUE INDEX "paystack_transactions_reference_key" ON "paystack_transactions"("reference");
CREATE INDEX "paystack_transactions_invoiceId_idx" ON "paystack_transactions"("invoiceId");
-- At most one open link per bill.
CREATE UNIQUE INDEX "paystack_transactions_one_open" ON "paystack_transactions"("invoiceId") WHERE "status" = 'PENDING';
ALTER TABLE "paystack_transactions" ADD CONSTRAINT "paystack_transactions_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
