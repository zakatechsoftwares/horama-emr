-- 154: an administrator may confirm payment-setting changes with a one-time code sent to their email,
-- instead of an authenticator app. Only a hash is stored; a code lasts 10 minutes, allows 5 tries, works once.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.merchant_email_codes(
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 actor_id text NOT NULL,
 code_hash text NOT NULL CHECK(length(code_hash)=64),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 attempts int NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 used_at timestamptz,
 PRIMARY KEY(hospital_id,actor_id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id),
 CHECK(expires_at<=created_at+interval '10 minutes')
);
ALTER TABLE cloud_core.merchant_email_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.merchant_email_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY email_code_tenant ON cloud_core.merchant_email_codes TO zak_horama_api
 USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
REVOKE ALL ON cloud_core.merchant_email_codes FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE(code_hash,created_at,expires_at,attempts,used_at) ON cloud_core.merchant_email_codes TO zak_horama_api;
COMMIT;
