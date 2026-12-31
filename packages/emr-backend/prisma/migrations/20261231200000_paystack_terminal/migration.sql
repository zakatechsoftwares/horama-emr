-- Paystack Terminal (card machine): the hospital's chosen terminal, and payment requests pushed to it.
ALTER TABLE "paystack_settings" ADD COLUMN "terminalId" TEXT, ADD COLUMN "terminalName" TEXT;
ALTER TABLE "paystack_transactions" ADD COLUMN "requestId" BIGINT;
CREATE UNIQUE INDEX "paystack_transactions_requestId_key" ON "paystack_transactions"("requestId");
ALTER TABLE "paystack_transactions" DROP CONSTRAINT "paystack_transactions_channel";
ALTER TABLE "paystack_transactions" ADD CONSTRAINT "paystack_transactions_channel" CHECK ("channel" IS NULL OR "channel" IN ('card','bank_transfer','terminal'));
