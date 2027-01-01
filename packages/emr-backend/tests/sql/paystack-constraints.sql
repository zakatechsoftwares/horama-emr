-- CI only: the sample's migration history cannot replay from an empty database, so CI builds the schema
-- with `prisma db push` and then adds the constraints that Prisma's schema language cannot express.
-- They match the production migrations 20261230190000, 20261231190000, 20261231200000 and 20270101100000.
CREATE UNIQUE INDEX IF NOT EXISTS "paystack_transactions_one_open" ON "paystack_transactions"("invoiceId") WHERE "status" = 'PENDING';
ALTER TABLE "paystack_transactions" ADD CONSTRAINT "paystack_transactions_status" CHECK ("status" IN ('PENDING','PAID','CANCELLED','FAILED'));
ALTER TABLE "paystack_transactions" ADD CONSTRAINT "paystack_transactions_channel" CHECK ("channel" IS NULL OR "channel" IN ('card','bank_transfer','terminal'));
ALTER TABLE "paystack_transactions" ADD CONSTRAINT "paystack_transactions_paid_allocation" CHECK (
  "status" <> 'PAID' OR ("billAmount" IS NOT NULL AND "walletAmount" IS NOT NULL AND "billAmount" >= 0 AND "walletAmount" >= 0
    AND "billAmount" + "walletAmount" = "amount"
    AND ("billAmount" = 0) = ("paymentId" IS NULL) AND ("walletAmount" = 0) = ("walletTransactionId" IS NULL)));
