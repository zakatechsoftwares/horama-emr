-- Paystack TEST integrity (review findings S1–S4):
-- each verified payment posts its bill and wallet legs once, in one transaction, and records them here;
-- terminal requests keep Paystack's own identifiers; late or unmatched provider events are kept for review;
-- a short collection lease serialises cashier payments with opening a Paystack link on the same bill.
ALTER TABLE "paystack_transactions"
  ADD COLUMN "billAmount" DECIMAL(12,2),
  ADD COLUMN "walletAmount" DECIMAL(12,2),
  ADD COLUMN "paymentId" TEXT,
  ADD COLUMN "walletTransactionId" TEXT,
  ADD COLUMN "followUpDoneAt" TIMESTAMP(3),
  ADD COLUMN "followUpClaimedUntil" TIMESTAMP(3),
  ADD COLUMN "followUpNoticesAt" TIMESTAMP(3),
  ADD COLUMN "keyId" TEXT,
  ADD COLUMN "needsReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "requestCode" TEXT,
  ADD COLUMN "offlineReference" TEXT;
CREATE UNIQUE INDEX "paystack_transactions_paymentId_key" ON "paystack_transactions"("paymentId");
CREATE UNIQUE INDEX "paystack_transactions_walletTransactionId_key" ON "paystack_transactions"("walletTransactionId");
CREATE UNIQUE INDEX "paystack_transactions_requestCode_key" ON "paystack_transactions"("requestCode");
-- Payments settled before this change already ran their follow-up; never run it again.
UPDATE "paystack_transactions" SET "followUpDoneAt" = COALESCE("paidAt", CURRENT_TIMESTAMP), "followUpNoticesAt" = COALESCE("paidAt", CURRENT_TIMESTAMP) WHERE "status" = 'PAID';
-- A PAID row always carries its allocation, and the two legs add up to what Paystack collected.
-- NOT VALID: rows settled before this change have no recorded split and are left as they are.
ALTER TABLE "paystack_transactions" ADD CONSTRAINT "paystack_transactions_paid_allocation" CHECK (
  "status" <> 'PAID' OR ("billAmount" IS NOT NULL AND "walletAmount" IS NOT NULL AND "billAmount" >= 0 AND "walletAmount" >= 0
    AND "billAmount" + "walletAmount" = "amount"
    AND ("billAmount" = 0) = ("paymentId" IS NULL) AND ("walletAmount" = 0) = ("walletTransactionId" IS NULL))) NOT VALID;

CREATE TABLE "paystack_events" (
  "id" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "reference" TEXT,
  "requestCode" TEXT,
  "matched" BOOLEAN NOT NULL DEFAULT false,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "paystack_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "paystack_events_matched_idx" ON "paystack_events"("matched", "receivedAt");

ALTER TABLE "invoices" ADD COLUMN "collectingUntil" TIMESTAMP(3);

-- Every saved key, encrypted, kept after replacement or disconnection (fourth recheck, S3/S5).
CREATE TABLE "paystack_keys" (
  "id" TEXT NOT NULL,
  "encryptedKey" TEXT NOT NULL,
  "firstSavedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "retiredAt" TIMESTAMP(3),
  CONSTRAINT "paystack_keys_pkey" PRIMARY KEY ("id")
);
