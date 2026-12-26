-- Completely separate fictional ledger for hosted checkout and reconciliation.
-- No triggers, foreign keys or writes to invoice/payment/family/patient balances.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.horama_merchant_connections ADD COLUMN connection_version uuid NOT NULL DEFAULT gen_random_uuid();

CREATE TABLE cloud_core.horama_merchant_sandbox_intents (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 request_id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN ('PAYSTACK','FLUTTERWAVE','MONNIFY')),
 connection_version uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('INVOICE','FAMILY_DEPOSIT','WALLET_DEPOSIT')),
 reference text GENERATED ALWAYS AS ('ZAK-TEST-' || id::text) STORED,
 amount_kobo integer NOT NULL CHECK(amount_kobo BETWEEN 10000 AND 1000000),
 currency text NOT NULL DEFAULT 'NGN' CHECK(currency='NGN'),
 environment text NOT NULL DEFAULT 'SANDBOX' CHECK(environment='SANDBOX'),
 status text NOT NULL DEFAULT 'INITIALIZING' CHECK(status IN ('INITIALIZING','PENDING','REVIEW','VERIFIED')),
 checkout_url text CHECK(checkout_url IS NULL OR (length(checkout_url)<=2048 AND checkout_url LIKE 'https://%')),
 initialized_transaction_id text CHECK(initialized_transaction_id IS NULL OR length(initialized_transaction_id)<=160),
 created_by text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 last_checked_at timestamptz,
 PRIMARY KEY(hospital_id,id),
 UNIQUE(id),
 UNIQUE(hospital_id,id,provider,amount_kobo),
 UNIQUE(hospital_id,request_id),
 FOREIGN KEY(hospital_id,created_by) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE INDEX horama_sandbox_intents_recent ON cloud_core.horama_merchant_sandbox_intents(hospital_id,created_at DESC);
CREATE TABLE cloud_core.horama_merchant_sandbox_receipts (
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 intent_id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN ('PAYSTACK','FLUTTERWAVE','MONNIFY')),
 transaction_id text NOT NULL CHECK(length(transaction_id) BETWEEN 1 AND 160),
 amount_kobo integer NOT NULL CHECK(amount_kobo BETWEEN 10000 AND 1000000),
 receipt_no text GENERATED ALWAYS AS ('TEST-RECEIPT-' || intent_id::text) STORED,
 verified_by text NOT NULL,
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,intent_id),
 UNIQUE(hospital_id,provider,transaction_id),
 FOREIGN KEY(hospital_id,intent_id,provider,amount_kobo) REFERENCES cloud_core.horama_merchant_sandbox_intents(hospital_id,id,provider,amount_kobo),
 FOREIGN KEY(hospital_id,verified_by) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_core.horama_merchant_sandbox_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_sandbox_intents FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_sandbox_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_merchant_sandbox_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_merchant_sandbox_intents,cloud_core.horama_merchant_sandbox_receipts FROM PUBLIC;
CREATE POLICY merchant_sandbox_intent_tenant ON cloud_core.horama_merchant_sandbox_intents FOR ALL TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
CREATE POLICY merchant_sandbox_receipt_read ON cloud_core.horama_merchant_sandbox_receipts FOR SELECT TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital());
CREATE POLICY merchant_sandbox_receipt_insert ON cloud_core.horama_merchant_sandbox_receipts FOR INSERT TO zak_horama_api
 WITH CHECK(hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT ON cloud_core.horama_merchant_sandbox_intents TO zak_horama_api;
GRANT UPDATE(status,checkout_url,initialized_transaction_id,last_checked_at) ON cloud_core.horama_merchant_sandbox_intents TO zak_horama_api;
GRANT SELECT,INSERT ON cloud_core.horama_merchant_sandbox_receipts TO zak_horama_api;
COMMIT;
