-- ONLY installed in the disposable job. Ordinary sandbox deployments have no binding table.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
DO $$ BEGIN IF current_database()<>'zakatech_cloud_ci' THEN RAISE EXCEPTION 'Disposable only'; END IF; END $$;
CREATE TABLE cloud_core.ci_invoice_orders (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 intent_id uuid NOT NULL, patient_id text NOT NULL, invoice_id text NOT NULL, cashier_id text NOT NULL,
 payment_id text, cleared boolean NOT NULL DEFAULT false,
 PRIMARY KEY(hospital_id,intent_id),
 FOREIGN KEY(hospital_id,intent_id) REFERENCES cloud_core.horama_merchant_sandbox_intents(hospital_id,id),
 FOREIGN KEY(hospital_id,invoice_id) REFERENCES cloud_emr.invoices(hospital_id,id),
 FOREIGN KEY(hospital_id,patient_id) REFERENCES cloud_emr.patients(hospital_id,id),
 FOREIGN KEY(hospital_id,cashier_id) REFERENCES cloud_emr.users(hospital_id,id),
 FOREIGN KEY(hospital_id,payment_id) REFERENCES cloud_emr.payments(hospital_id,id)
);
ALTER TABLE cloud_core.ci_invoice_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.ci_invoice_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY ci_order_tenant ON cloud_core.ci_invoice_orders TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE(payment_id,cleared) ON cloud_core.ci_invoice_orders TO zak_horama_api;
COMMIT;
