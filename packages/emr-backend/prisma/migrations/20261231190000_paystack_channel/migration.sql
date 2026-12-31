-- How the patient pays on a Paystack link: card (POS / ATM card), bank_transfer, or any (null).
ALTER TABLE "paystack_transactions" ADD COLUMN "channel" TEXT;
ALTER TABLE "paystack_transactions" ADD CONSTRAINT "paystack_transactions_channel" CHECK ("channel" IS NULL OR "channel" IN ('card','bank_transfer'));
