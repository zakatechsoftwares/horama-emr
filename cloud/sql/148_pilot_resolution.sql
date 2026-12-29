BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;
ALTER TABLE cloud_core.horama_pilot_orders
 ADD COLUMN resolution text CHECK(resolution IN ('MANUAL_POST','REFUNDED','CANCELLED')),
 ADD COLUMN resolved_by text, ADD COLUMN resolved_at timestamptz, ADD COLUMN manual_payment text,
 ADD FOREIGN KEY(hospital_id,resolved_by) REFERENCES cloud_emr.users(hospital_id,id),
 ADD FOREIGN KEY(hospital_id,manual_payment) REFERENCES cloud_emr.payments(hospital_id,id),
 ADD UNIQUE(hospital_id,manual_payment),
 ADD CHECK ((resolution IS NULL AND resolved_by IS NULL AND resolved_at IS NULL AND manual_payment IS NULL)
   OR (resolution IS NOT NULL AND resolved_by IS NOT NULL AND resolved_at IS NOT NULL
       AND payment_id IS NULL AND (resolution='MANUAL_POST')=(manual_payment IS NOT NULL)));
CREATE FUNCTION cloud_core.keep_resolution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.resolution IS NOT NULL THEN RAISE EXCEPTION 'Closed pilot order'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER keep_resolution BEFORE UPDATE ON cloud_core.horama_pilot_orders
 FOR EACH ROW EXECUTE FUNCTION cloud_core.keep_resolution();
GRANT UPDATE(resolution,resolved_by,resolved_at,manual_payment) ON cloud_core.horama_pilot_orders TO zak_horama_api;
DROP INDEX cloud_core.pilot_open_invoice;
CREATE UNIQUE INDEX pilot_open_invoice ON cloud_core.horama_pilot_orders(hospital_id,invoice_id)
 WHERE payment_id IS NULL AND expected_balance IS NOT NULL AND resolution IS NULL;
COMMIT;
