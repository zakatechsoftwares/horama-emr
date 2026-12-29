BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;
ALTER TABLE cloud_core.horama_pilot_orders ADD COLUMN hold_reason text
 CHECK(hold_reason IN ('CASHIER_INACTIVE','INVOICE_CHANGED','POSTING_ERROR'));
GRANT UPDATE(hold_reason) ON cloud_core.horama_pilot_orders TO zak_horama_api;
COMMIT;
