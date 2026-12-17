BEGIN;
SET LOCAL ROLE zak_cloud_owner;
-- Current connection only. Credential replacement or disconnection invalidates the endpoint.
ALTER TABLE cloud_core.horama_merchant_connections
 ADD COLUMN webhook_endpoint_id uuid,
 ADD COLUMN webhook_hospital_code text,
 ADD COLUMN webhook_encrypted_secret text,
 ADD COLUMN webhook_configured_at timestamptz,
 ADD CONSTRAINT horama_sandbox_webhook_shape CHECK(
   (webhook_endpoint_id IS NULL AND webhook_hospital_code IS NULL AND webhook_encrypted_secret IS NULL AND webhook_configured_at IS NULL)
   OR (webhook_endpoint_id IS NOT NULL AND webhook_hospital_code IS NOT NULL AND webhook_hospital_code ~ '^[a-z0-9][a-z0-9-]{1,62}$' AND webhook_configured_at IS NOT NULL AND
     ((provider='MONNIFY' AND webhook_encrypted_secret IS NULL)
      OR (provider IN ('PAYSTACK','FLUTTERWAVE') AND webhook_encrypted_secret IS NOT NULL AND webhook_encrypted_secret LIKE 'v1.%' AND length(webhook_encrypted_secret)<=2048))));
CREATE UNIQUE INDEX horama_sandbox_webhook_endpoint ON cloud_core.horama_merchant_connections(webhook_endpoint_id) WHERE webhook_endpoint_id IS NOT NULL;

ALTER TABLE cloud_core.horama_merchant_connection_events
 DROP CONSTRAINT horama_merchant_connection_events_action_check,
 ADD CONSTRAINT horama_merchant_connection_events_action_check CHECK(action IN ('SANDBOX_VERIFIED','DISCONNECTED','WEBHOOK_CONFIGURED','WEBHOOK_REVOKED'));

-- No staff impersonation: automatic receipts have explicit WEBHOOK provenance, no fabricated user id.
ALTER TABLE cloud_core.horama_merchant_sandbox_receipts
 ALTER COLUMN verified_by DROP NOT NULL,
 ADD COLUMN verification_source text NOT NULL DEFAULT 'MANUAL',
 ADD CONSTRAINT sandbox_receipt_provenance CHECK(
   (verification_source='MANUAL' AND verified_by IS NOT NULL)
   OR (verification_source='WEBHOOK' AND verified_by IS NULL));
COMMIT;
