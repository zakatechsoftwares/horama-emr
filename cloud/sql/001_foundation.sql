-- Zakatech EMR Cloud foundation. Standalone prototype, not an EMR migration.
-- Run only on an isolated Cloud development database. Never on a customer DB.
BEGIN;
CREATE ROLE zak_cloud_owner NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE zak_cloud_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE ROLE zak_cloud_control NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
CREATE SCHEMA cloud_core AUTHORIZATION zak_cloud_owner;
SET LOCAL ROLE zak_cloud_owner;
REVOKE ALL ON SCHEMA cloud_core FROM PUBLIC;
GRANT USAGE ON SCHEMA cloud_core TO zak_cloud_runtime, zak_cloud_control;

CREATE TABLE cloud_core.hospitals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  status text NOT NULL DEFAULT 'PROVISIONING' CHECK (status IN ('PROVISIONING','ACTIVE','SUSPENDED','ARCHIVED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cloud_core.identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email=lower(trim(email)) AND length(email) BETWEEN 3 AND 254),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cloud_core.memberships (
  hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
  identity_id uuid NOT NULL REFERENCES cloud_core.identities(id),
  role text NOT NULL CHECK (role IN ('HOSPITAL_ADMIN','CLINICIAN','STAFF')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hospital_id,identity_id)
);
CREATE INDEX memberships_identity_idx ON cloud_core.memberships(identity_id,hospital_id);
CREATE TABLE cloud_core.plans (
  code text PRIMARY KEY,
  name text NOT NULL,
  currency char(3) NOT NULL DEFAULT 'NGN' CHECK (currency='NGN'),
  monthly_minor_units bigint NOT NULL CHECK (monthly_minor_units >= 0),
  active boolean NOT NULL DEFAULT true
);
CREATE TABLE cloud_core.subscriptions (
  hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),
  plan_code text NOT NULL REFERENCES cloud_core.plans(code),
  status text NOT NULL CHECK (status IN ('TRIAL','ACTIVE','PAST_DUE','CANCELLED')),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL CHECK (period_end > period_start),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cloud_core.hospital_settings (
  hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
  setting_key text NOT NULL CHECK (setting_key IN ('HOSPITAL_NAME','HOSPITAL_ADDRESS','HOSPITAL_EMAIL','HOSPITAL_PHONE','HOSPITAL_TAGLINE')),
  setting_value text NOT NULL CHECK (length(setting_value)<=1000),
  PRIMARY KEY (hospital_id,setting_key)
);

-- Set these transaction-locally after authentication in trusted server code.
-- GUCs do not themselves authenticate a user: never expose SQL or runtime credentials.
CREATE FUNCTION cloud_core.context_hospital() RETURNS uuid LANGUAGE sql STABLE
SET search_path=pg_catalog AS $$ SELECT nullif(current_setting('zakatech.hospital_id',true),'')::uuid $$;
CREATE FUNCTION cloud_core.context_identity() RETURNS uuid LANGUAGE sql STABLE
SET search_path=pg_catalog AS $$ SELECT nullif(current_setting('zakatech.identity_id',true),'')::uuid $$;
REVOKE ALL ON FUNCTION cloud_core.context_hospital(), cloud_core.context_identity() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.context_hospital(), cloud_core.context_identity() TO zak_cloud_runtime;

-- Identity activity is checked through a narrowly scoped read policy.
-- The runtime may only read the id and active status of its own identity.
ALTER TABLE cloud_core.identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.identities FORCE ROW LEVEL SECURITY;
CREATE POLICY own_identity ON cloud_core.identities FOR SELECT TO zak_cloud_runtime
  USING (id=cloud_core.context_identity() AND active);
GRANT SELECT(id,active) ON cloud_core.identities TO zak_cloud_runtime;

ALTER TABLE cloud_core.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY own_membership ON cloud_core.memberships FOR SELECT TO zak_cloud_runtime
  USING (hospital_id=cloud_core.context_hospital() AND identity_id=cloud_core.context_identity() AND active
    AND EXISTS (SELECT 1 FROM cloud_core.identities i WHERE i.id=identity_id AND i.active));
GRANT SELECT ON cloud_core.memberships TO zak_cloud_runtime;

CREATE FUNCTION cloud_core.has_membership(required_role text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core
AS $$ SELECT EXISTS (SELECT 1 FROM cloud_core.memberships m WHERE m.hospital_id=cloud_core.context_hospital()
  AND m.identity_id=cloud_core.context_identity() AND m.active AND (required_role IS NULL OR m.role=required_role)) $$;
REVOKE ALL ON FUNCTION cloud_core.has_membership(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.has_membership(text) TO zak_cloud_runtime;

ALTER TABLE cloud_core.hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.hospitals FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_hospital ON cloud_core.hospitals FOR SELECT TO zak_cloud_runtime
  USING (id=cloud_core.context_hospital() AND cloud_core.has_membership());
GRANT SELECT ON cloud_core.hospitals TO zak_cloud_runtime;

ALTER TABLE cloud_core.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_subscription ON cloud_core.subscriptions FOR SELECT TO zak_cloud_runtime
  USING (hospital_id=cloud_core.context_hospital() AND cloud_core.has_membership());
GRANT SELECT ON cloud_core.subscriptions TO zak_cloud_runtime;

ALTER TABLE cloud_core.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.plans FORCE ROW LEVEL SECURITY;
CREATE POLICY available_plans ON cloud_core.plans FOR SELECT TO zak_cloud_runtime
  USING (active AND cloud_core.has_membership());
GRANT SELECT ON cloud_core.plans TO zak_cloud_runtime;

ALTER TABLE cloud_core.hospital_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.hospital_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_settings_read ON cloud_core.hospital_settings FOR SELECT TO zak_cloud_runtime
  USING (hospital_id=cloud_core.context_hospital() AND cloud_core.has_membership());
CREATE POLICY tenant_settings_insert ON cloud_core.hospital_settings FOR INSERT TO zak_cloud_runtime
  WITH CHECK (hospital_id=cloud_core.context_hospital() AND cloud_core.has_membership('HOSPITAL_ADMIN'));
CREATE POLICY tenant_settings_update ON cloud_core.hospital_settings FOR UPDATE TO zak_cloud_runtime
  USING (hospital_id=cloud_core.context_hospital() AND cloud_core.has_membership('HOSPITAL_ADMIN'))
  WITH CHECK (hospital_id=cloud_core.context_hospital() AND cloud_core.has_membership('HOSPITAL_ADMIN'));
GRANT SELECT, INSERT, UPDATE(setting_value) ON cloud_core.hospital_settings TO zak_cloud_runtime;

-- Separate operator/control-plane role; not inherited by tenant runtime.
-- No DELETE rights. Platform operator authentication and audit are future gates.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hospitals','identities','memberships','plans','subscriptions','hospital_settings'] LOOP
    EXECUTE format('CREATE POLICY control_access ON cloud_core.%I FOR ALL TO zak_cloud_control USING (true) WITH CHECK (true)',t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON cloud_core.%I TO zak_cloud_control',t);
  END LOOP;
END $$;
COMMIT;
