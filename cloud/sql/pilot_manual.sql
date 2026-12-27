-- Isolated pilot only. Keep signed PAYMENT_LINK evidence separate.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $$ BEGIN
 IF current_database()<>'zakatech_cloud_payment_pilot' OR to_regrole('zak_pilot_horama') IS NULL
 THEN RAISE EXCEPTION 'Wrong pilot target'; END IF;
END $$;
ALTER TYPE cloud_emr."PaymentMethod" ADD VALUE IF NOT EXISTS 'PAYSTACK_EXTERNAL';
ALTER TABLE cloud_core.horama_collection_references
 DROP CONSTRAINT horama_collection_references_method_check,
 ADD CONSTRAINT horama_collection_references_method_check CHECK(
 method IN ('CASH','BANK_TRANSFER','POS','PAYMENT_LINK') OR
 (method='PAYSTACK_EXTERNAL' AND target_kind='INVOICE'));
COMMIT;
