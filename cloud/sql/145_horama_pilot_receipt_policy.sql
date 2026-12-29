-- Isolated fictional installs only. Keep the order boundary when the posting worker is off.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;

CREATE POLICY pilot_requires_notification ON cloud_core.horama_merchant_sandbox_receipts
 AS RESTRICTIVE FOR INSERT TO zak_horama_api
 WITH CHECK (verification_source='WEBHOOK' OR NOT EXISTS (
   SELECT 1 FROM cloud_core.horama_pilot_orders o
   WHERE o.hospital_id=horama_merchant_sandbox_receipts.hospital_id
     AND o.intent_id=horama_merchant_sandbox_receipts.intent_id));

CREATE POLICY pilot_separate_returns ON cloud_core.horama_sandbox_events
 AS RESTRICTIVE FOR INSERT TO zak_horama_api
 WITH CHECK (NOT EXISTS (
   SELECT 1 FROM cloud_core.horama_pilot_orders o
   WHERE o.hospital_id=horama_sandbox_events.hospital_id AND o.intent_id=horama_sandbox_events.intent_id));
COMMIT;
