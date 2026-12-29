-- Fictional pilot only. Never include in shared staging bootstrap.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;
CREATE TABLE cloud_core.horama_pilot_finance (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 intent_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 actor_id text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 kind text NOT NULL CHECK(kind IN ('MATCH','REVIEW','REFUND','REVERSAL')),
 returned_kobo integer NOT NULL CHECK(returned_kobo BETWEEN 0 AND 1000000),
 details jsonb NOT NULL,
 PRIMARY KEY(hospital_id,intent_id,revision),
 FOREIGN KEY(hospital_id,intent_id) REFERENCES cloud_core.horama_pilot_orders(hospital_id,intent_id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_core.horama_pilot_finance ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_pilot_finance FORCE ROW LEVEL SECURITY;
CREATE POLICY finance_scope ON cloud_core.horama_pilot_finance TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT(intent_id,revision,actor_id,kind,returned_kobo,details)
 ON cloud_core.horama_pilot_finance TO zak_horama_api;
COMMIT;
