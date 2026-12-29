-- Install only after 141 in isolated pilot or CI.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;
ALTER TABLE cloud_core.horama_pilot_orders ADD COLUMN queue_claimed_at timestamptz;
GRANT UPDATE(queue_claimed_at) ON cloud_core.horama_pilot_orders TO zak_horama_api;
CREATE TABLE cloud_core.horama_pilot_recovery (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 intent_id uuid NOT NULL,
 actor_id text NOT NULL,
 attempted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,intent_id,attempted_at),
 FOREIGN KEY(hospital_id,intent_id) REFERENCES cloud_core.horama_pilot_orders(hospital_id,intent_id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_core.horama_pilot_recovery ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_pilot_recovery FORCE ROW LEVEL SECURITY;
CREATE POLICY recovery_scope ON cloud_core.horama_pilot_recovery TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT(intent_id,actor_id) ON cloud_core.horama_pilot_recovery TO zak_horama_api;
COMMIT;
