-- Cloud external-payment attestations; no payment provider or bank transfer is invoked.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_external_payment_challenges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 actor_id text NOT NULL,
 payload_hash text NOT NULL CHECK(payload_hash ~ '^[0-9a-f]{64}$'),
 otp_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL DEFAULT (clock_timestamp()+interval '5 minutes'),
 attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 used_at timestamptz,
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE INDEX horama_external_challenge_rate ON cloud_core.horama_external_payment_challenges(hospital_id,actor_id,created_at);
CREATE TABLE cloud_core.horama_external_payments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 actor_id text NOT NULL,
 expense_id text,
 payroll_id text,
 amount numeric(12,2) NOT NULL CHECK(amount>0),
 method text NOT NULL CHECK(method IN ('CASH','BANK_TRANSFER','POS')),
 reference text NOT NULL CHECK(reference ~ '^[A-Z0-9][A-Z0-9._/-]{2,119}$'),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(num_nonnulls(expense_id,payroll_id)=1),
 UNIQUE(hospital_id,reference),
 UNIQUE(hospital_id,expense_id),
 UNIQUE(hospital_id,payroll_id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id),
 FOREIGN KEY(hospital_id,expense_id) REFERENCES cloud_emr.expenses(hospital_id,id),
 FOREIGN KEY(hospital_id,payroll_id) REFERENCES cloud_emr.payrolls(hospital_id,id)
);
ALTER TABLE cloud_core.horama_external_payment_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_external_payment_challenges FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_external_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_external_payments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_external_payment_challenges,cloud_core.horama_external_payments FROM PUBLIC;
CREATE POLICY external_challenge_scope ON cloud_core.horama_external_payment_challenges FOR ALL TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
CREATE POLICY external_payment_read ON cloud_core.horama_external_payments FOR SELECT TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital());
CREATE POLICY external_payment_insert ON cloud_core.horama_external_payments FOR INSERT TO zak_horama_api
 WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT ON cloud_core.horama_external_payment_challenges,cloud_core.horama_external_payments TO zak_horama_api;
GRANT UPDATE(attempts,used_at) ON cloud_core.horama_external_payment_challenges TO zak_horama_api;
COMMIT;
