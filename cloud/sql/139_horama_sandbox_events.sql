-- Operator simulations only. Always use the original receipt amount and currency.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_sandbox_events (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 intent_id uuid NOT NULL,
 kind text NOT NULL CHECK (kind IN ('SETTLED','REFUNDED','REVERSED')),
 actor_id text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (hospital_id,intent_id,kind),
 FOREIGN KEY (hospital_id,intent_id) REFERENCES cloud_core.horama_merchant_sandbox_receipts(hospital_id,intent_id),
 FOREIGN KEY (hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE UNIQUE INDEX sandbox_one_return ON cloud_core.horama_sandbox_events(hospital_id,intent_id)
 WHERE kind IN ('REFUNDED','REVERSED');
ALTER TABLE cloud_core.horama_sandbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_sandbox_events FORCE ROW LEVEL SECURITY;
CREATE POLICY sandbox_event_context ON cloud_core.horama_sandbox_events TO zak_horama_api
 USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT ON cloud_core.horama_sandbox_events TO zak_horama_api;
GRANT INSERT(intent_id,kind,actor_id) ON cloud_core.horama_sandbox_events TO zak_horama_api;
COMMIT;
