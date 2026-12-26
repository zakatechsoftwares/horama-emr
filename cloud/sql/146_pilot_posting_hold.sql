BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.horama_pilot_orders ADD COLUMN hold_reason text
 CHECK(hold_reason IN ('CASHIER_INACTIVE','INVOICE_CHANGED','POSTING_ERROR'));
GRANT UPDATE(hold_reason) ON cloud_core.horama_pilot_orders TO zak_horama_api;
COMMIT;
