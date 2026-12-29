-- Isolated fictional payment pilot and disposable CI only. Exclude from shared staging.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_payment_pilot','zakatech_cloud_staging') THEN RAISE EXCEPTION 'Isolated pilot only'; END IF; END $$;
CREATE TABLE cloud_core.horama_pilot_orders (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 intent_id uuid NOT NULL, patient_id text NOT NULL, invoice_id text NOT NULL, cashier_id text NOT NULL,
 expected_balance numeric(12,2), review_required boolean NOT NULL DEFAULT false, payment_id text, cleared boolean NOT NULL DEFAULT false,
 PRIMARY KEY(hospital_id,intent_id),
 FOREIGN KEY(hospital_id,intent_id) REFERENCES cloud_core.horama_merchant_sandbox_intents(hospital_id,id),
 FOREIGN KEY(hospital_id,invoice_id) REFERENCES cloud_emr.invoices(hospital_id,id),
 FOREIGN KEY(hospital_id,patient_id) REFERENCES cloud_emr.patients(hospital_id,id),
 FOREIGN KEY(hospital_id,cashier_id) REFERENCES cloud_emr.users(hospital_id,id),
 FOREIGN KEY(hospital_id,payment_id) REFERENCES cloud_emr.payments(hospital_id,id)
);
ALTER TABLE cloud_core.horama_pilot_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_pilot_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY pilot_order_tenant ON cloud_core.horama_pilot_orders TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE(payment_id,cleared,review_required) ON cloud_core.horama_pilot_orders TO zak_horama_api;
CREATE UNIQUE INDEX pilot_open_invoice ON cloud_core.horama_pilot_orders(hospital_id,invoice_id) WHERE payment_id IS NULL AND expected_balance IS NOT NULL;
COMMIT;
