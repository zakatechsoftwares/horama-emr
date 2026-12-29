-- Disposable CI only. Cause a real database error after the payment insert.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database()<>'zakatech_cloud_ci' THEN RAISE EXCEPTION 'CI only'; END IF; END $$;
ALTER TABLE cloud_core.horama_pilot_orders ADD CONSTRAINT ci_posting_fault
 CHECK(invoice_id<>'ci-posting-fault' OR payment_id IS NULL);
COMMIT;
