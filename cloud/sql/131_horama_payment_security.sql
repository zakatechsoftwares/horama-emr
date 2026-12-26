-- Cloud security review: append-only external collection references and durable merchant reconfirmation quota.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_collection_references (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 reference text NOT NULL CHECK(reference ~ '^[A-Z0-9][A-Z0-9._/-]{2,127}$'),
 target_kind text NOT NULL CHECK(target_kind IN ('INVOICE','FAMILY','WALLET','WALLET_REFUND')),
 target_id text NOT NULL,
 amount numeric(12,2) NOT NULL CHECK(amount>0),
 method text NOT NULL CHECK(method IN ('CASH','BANK_TRANSFER','POS','PAYMENT_LINK')),
 actor_id text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,reference),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
-- One small durable counter per proprietor/administrator; never stores a password or OTP.
CREATE TABLE cloud_core.horama_merchant_reconfirm_limits (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 actor_id text NOT NULL,
 window_start timestamptz NOT NULL DEFAULT clock_timestamp(),
 attempts integer NOT NULL DEFAULT 1 CHECK(attempts BETWEEN 1 AND 10),
 PRIMARY KEY(hospital_id,actor_id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_core.horama_collection_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_collection_references FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_reconfirm_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_reconfirm_limits FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_collection_references,cloud_core.horama_merchant_reconfirm_limits FROM PUBLIC;
CREATE POLICY collection_ref_read ON cloud_core.horama_collection_references FOR SELECT TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital());
CREATE POLICY collection_ref_insert ON cloud_core.horama_collection_references FOR INSERT TO zak_horama_api
 WITH CHECK(hospital_id=cloud_core.context_hospital());
CREATE POLICY merchant_limit_scope ON cloud_core.horama_merchant_reconfirm_limits FOR ALL TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT ON cloud_core.horama_collection_references,cloud_core.horama_merchant_reconfirm_limits TO zak_horama_api;
GRANT UPDATE(window_start,attempts) ON cloud_core.horama_merchant_reconfirm_limits TO zak_horama_api;
-- Historical reference checks (no backfill: existing receipts may have reused references; do not rewrite them).
CREATE INDEX horama_payment_ref_normalized ON cloud_emr.payments(hospital_id,upper(btrim(reference))) WHERE reference IS NOT NULL;
CREATE INDEX horama_family_deposit_ref_normalized ON cloud_emr.family_transactions(hospital_id,upper(btrim(reference))) WHERE reference IS NOT NULL AND type='DEPOSIT';
CREATE INDEX horama_wallet_deposit_ref_normalized ON cloud_emr.patient_wallet_transactions(hospital_id,upper(btrim(reference))) WHERE reference IS NOT NULL AND type IN ('DEPOSIT','REFUND');
COMMIT;
