-- Standalone Cloud prototype. Apply after 001, only in dedicated Cloud development DB.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL REFERENCES cloud_core.identities(id),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
ALTER TABLE cloud_core.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.sessions FORCE ROW LEVEL SECURITY;
CREATE FUNCTION cloud_core.context_session() RETURNS uuid LANGUAGE sql STABLE
SET search_path=pg_catalog AS $$ SELECT nullif(current_setting('zakatech.session_id',true),'')::uuid $$;
REVOKE ALL ON FUNCTION cloud_core.context_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.context_session() TO zak_cloud_runtime;
CREATE POLICY own_session ON cloud_core.sessions FOR SELECT TO zak_cloud_runtime
 USING (id=cloud_core.context_session() AND identity_id=cloud_core.context_identity() AND revoked_at IS NULL AND expires_at > now()
 AND EXISTS (SELECT 1 FROM cloud_core.identities i WHERE i.id=identity_id AND i.active));
GRANT SELECT(id,identity_id,expires_at,revoked_at) ON cloud_core.sessions TO zak_cloud_runtime;
CREATE POLICY control_sessions ON cloud_core.sessions FOR ALL TO zak_cloud_control USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE(revoked_at) ON cloud_core.sessions TO zak_cloud_control;
COMMIT;
