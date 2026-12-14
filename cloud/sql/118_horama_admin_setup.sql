-- 118: first administrator of a hospital sets a password for the Enterprise (client-horama) screens on Cloud.
-- Zakatech links a new hospital's first administrator to an existing identity (068); that staff account has no
-- password. The Enterprise server sends that administrator a one-time link (by the email on the account) to set
-- one. Only accounts still without a password can use it; everyone else is managed in the Staff Users screen.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_admin_setup(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
 user_id text NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(expires_at > created_at AND expires_at <= created_at + interval '24 hours'),
 FOREIGN KEY(hospital_id,user_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE CASCADE
);
CREATE INDEX horama_admin_setup_user ON cloud_core.horama_admin_setup(hospital_id,user_id,created_at);
ALTER TABLE cloud_core.horama_admin_setup ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_admin_setup FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_admin_setup FROM PUBLIC;
CREATE POLICY horama_api_tenant ON cloud_core.horama_admin_setup FOR ALL TO zak_horama_api
 USING (hospital_id=cloud_core.context_hospital()) WITH CHECK (hospital_id=cloud_core.context_hospital());
GRANT SELECT,INSERT,UPDATE ON cloud_core.horama_admin_setup TO zak_horama_api;
COMMIT;
