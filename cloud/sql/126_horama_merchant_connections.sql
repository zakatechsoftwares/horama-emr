-- Cloud-only sandbox merchant onboarding. No payment records, platform billing or Enterprise tables modified.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_merchant_connections (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 provider text NOT NULL CHECK(provider IN ('PAYSTACK','FLUTTERWAVE','MONIEPOINT_POS','MONNIFY')),
 encrypted_credential text NOT NULL CHECK(encrypted_credential LIKE 'v1.%' AND length(encrypted_credential) <= 2048),
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_by text NOT NULL,
 PRIMARY KEY(hospital_id,provider),
 FOREIGN KEY(hospital_id,updated_by) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE TABLE cloud_core.horama_merchant_connection_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 provider text NOT NULL CHECK(provider IN ('PAYSTACK','FLUTTERWAVE','MONIEPOINT_POS','MONNIFY')),
 action text NOT NULL CHECK(action IN ('SANDBOX_VERIFIED','DISCONNECTED')),
 actor_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_core.horama_merchant_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_connection_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_connection_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_merchant_connections,cloud_core.horama_merchant_connection_events FROM PUBLIC;
CREATE POLICY merchant_connection_tenant ON cloud_core.horama_merchant_connections FOR ALL TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
CREATE POLICY merchant_event_read ON cloud_core.horama_merchant_connection_events FOR SELECT TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital());
CREATE POLICY merchant_event_insert ON cloud_core.horama_merchant_connection_events FOR INSERT TO zak_horama_api
 WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE,DELETE ON cloud_core.horama_merchant_connections TO zak_horama_api;
GRANT SELECT,INSERT ON cloud_core.horama_merchant_connection_events TO zak_horama_api;
COMMIT;

