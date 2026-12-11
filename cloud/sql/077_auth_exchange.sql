-- Authentication exchange candidate. Only a trusted separate server can call auth functions.
BEGIN;
CREATE ROLE zak_cloud_auth NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
SET LOCAL ROLE zak_cloud_owner;
GRANT USAGE ON SCHEMA cloud_core TO zak_cloud_auth;
CREATE OR REPLACE FUNCTION cloud_core.provision_connection() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT pg_has_role(session_user,'zak_cloud_provision','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_runtime','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_control','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_auth','MEMBER')
$$;
CREATE FUNCTION cloud_core.auth_connection() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT pg_has_role(session_user,'zak_cloud_auth','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_runtime','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_control','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_provision','MEMBER')
$$;
REVOKE ALL ON FUNCTION cloud_core.auth_connection() FROM PUBLIC;
CREATE TABLE cloud_core.auth_issuers(issuer text PRIMARY KEY CHECK(length(issuer) BETWEEN 9 AND 250),active boolean NOT NULL DEFAULT true);
CREATE TABLE cloud_core.auth_bindings(
 issuer text NOT NULL REFERENCES cloud_core.auth_issuers(issuer),subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 250),
 identity_id uuid UNIQUE REFERENCES cloud_core.identities(id),operator_id uuid UNIQUE REFERENCES cloud_core.platform_operators(id),
 bound_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(issuer,subject),CHECK(num_nonnulls(identity_id,operator_id)=1)
);
CREATE TABLE cloud_core.auth_invitations(
 id uuid PRIMARY KEY,hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),identity_id uuid NOT NULL,
 issuer text NOT NULL REFERENCES cloud_core.auth_issuers(issuer),token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),operator_session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 250),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),expires_at timestamptz NOT NULL,
 revoked_at timestamptz,consumed_at timestamptz,FOREIGN KEY(hospital_id,identity_id) REFERENCES cloud_core.memberships(hospital_id,identity_id),
 CHECK(expires_at>created_at),CHECK(NOT (revoked_at IS NOT NULL AND consumed_at IS NOT NULL))
);
CREATE UNIQUE INDEX auth_invitation_pending ON cloud_core.auth_invitations(identity_id) WHERE revoked_at IS NULL AND consumed_at IS NULL;
CREATE TABLE cloud_core.auth_exchange_events(
 issuer text NOT NULL,assertion_id text NOT NULL CHECK(length(assertion_id) BETWEEN 1 AND 250),subject text NOT NULL,session_id uuid NOT NULL UNIQUE,
 kind text NOT NULL CHECK(kind IN ('TENANT','OPERATOR')),mfa_attested boolean NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(issuer,assertion_id),FOREIGN KEY(issuer,subject) REFERENCES cloud_core.auth_bindings(issuer,subject)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['auth_issuers','auth_bindings','auth_invitations','auth_exchange_events'] LOOP
 EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision,zak_cloud_auth',t);
 END LOOP;END $$;
CREATE POLICY auth_issuer_read ON cloud_core.auth_issuers FOR SELECT TO zak_cloud_owner USING((cloud_core.auth_connection() OR cloud_core.provision_connection()) AND active);
CREATE POLICY auth_binding_read ON cloud_core.auth_bindings FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() OR cloud_core.provision_connection());
CREATE POLICY auth_binding_insert ON cloud_core.auth_bindings FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.auth_connection() AND identity_id IS NOT NULL AND operator_id IS NULL);
CREATE POLICY auth_invite_read ON cloud_core.auth_invitations FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() OR cloud_core.provision_connection());
CREATE POLICY auth_invite_insert ON cloud_core.auth_invitations FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND revoked_at IS NULL AND consumed_at IS NULL);
CREATE POLICY auth_invite_revoke ON cloud_core.auth_invitations FOR UPDATE TO zak_cloud_owner USING(cloud_core.provision_connection() AND revoked_at IS NULL AND consumed_at IS NULL) WITH CHECK(cloud_core.provision_connection() AND revoked_at IS NOT NULL AND consumed_at IS NULL);
CREATE POLICY auth_invite_consume ON cloud_core.auth_invitations FOR UPDATE TO zak_cloud_owner USING(cloud_core.auth_connection() AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>clock_timestamp()) WITH CHECK(cloud_core.auth_connection() AND consumed_at IS NOT NULL AND revoked_at IS NULL);
CREATE POLICY auth_exchange_insert ON cloud_core.auth_exchange_events FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.auth_connection());
CREATE POLICY auth_identity_read ON cloud_core.identities FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() AND active);
CREATE POLICY auth_member_read ON cloud_core.memberships FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() AND active);
CREATE POLICY auth_hospital_read ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() AND status IN ('ACTIVE','SUSPENDED','PROVISIONING'));
CREATE POLICY auth_operator_read ON cloud_core.platform_operators FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection() AND active);
CREATE POLICY auth_tenant_session_read ON cloud_core.sessions FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection());
CREATE POLICY auth_tenant_session_create ON cloud_core.sessions FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.auth_connection() AND revoked_at IS NULL AND expires_at<=clock_timestamp()+interval '15 minutes');
CREATE POLICY auth_tenant_session_revoke ON cloud_core.sessions FOR UPDATE TO zak_cloud_owner USING(cloud_core.auth_connection() AND revoked_at IS NULL) WITH CHECK(cloud_core.auth_connection() AND revoked_at IS NOT NULL);
CREATE POLICY auth_operator_session_read ON cloud_core.platform_operator_sessions FOR SELECT TO zak_cloud_owner USING(cloud_core.auth_connection());
CREATE POLICY auth_operator_session_create ON cloud_core.platform_operator_sessions FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.auth_connection() AND revoked_at IS NULL AND expires_at<=clock_timestamp()+interval '5 minutes');
CREATE POLICY auth_operator_session_revoke ON cloud_core.platform_operator_sessions FOR UPDATE TO zak_cloud_owner USING(cloud_core.auth_connection() AND revoked_at IS NULL) WITH CHECK(cloud_core.auth_connection() AND revoked_at IS NOT NULL);
CREATE FUNCTION cloud_core.issue_staff_invitation(p_operator uuid,p_session uuid,p_hospital uuid,p_identity uuid,p_issuer text,p_hash text,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); iid uuid:=gen_random_uuid(); expires timestamptz:=clock_timestamp()+interval '24 hours';
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF coalesce(p_hash,'') !~ '^[0-9a-f]{64}$' OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR NOT EXISTS(SELECT 1 FROM cloud_core.auth_issuers WHERE issuer=p_issuer AND active) THEN RAISE EXCEPTION 'Configured issuer and invitation evidence required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||p_identity::text,0));
 IF NOT EXISTS(SELECT 1 FROM cloud_core.memberships m JOIN cloud_core.identities i ON i.id=m.identity_id JOIN cloud_core.hospitals h ON h.id=m.hospital_id WHERE m.hospital_id=p_hospital AND m.identity_id=p_identity AND m.active AND i.active AND h.status IN ('ACTIVE','PROVISIONING')) THEN RAISE EXCEPTION 'Linked identity not found' USING ERRCODE='P0002';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.auth_bindings WHERE identity_id=p_identity) THEN RAISE EXCEPTION 'Identity already bound; managed recovery required' USING ERRCODE='23505';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.auth_invitations WHERE identity_id=p_identity AND hospital_id<>p_hospital AND revoked_at IS NULL AND consumed_at IS NULL) THEN RAISE EXCEPTION 'Existing invitation belongs to another hospital' USING ERRCODE='23505';END IF;
 UPDATE cloud_core.auth_invitations SET revoked_at=clock_timestamp() WHERE identity_id=p_identity AND hospital_id=p_hospital AND revoked_at IS NULL AND consumed_at IS NULL;
 INSERT INTO cloud_core.auth_invitations(id,hospital_id,identity_id,issuer,token_hash,operator_id,operator_session_id,reference,expires_at) VALUES(iid,p_hospital,p_identity,p_issuer,p_hash,actor,p_session,p_reference,expires);
 RETURN jsonb_build_object('id',iid,'hospitalId',p_hospital,'expiresAt',expires,'emailSent',false);
END $$;
CREATE FUNCTION cloud_core.exchange_verified_assertion(p_issuer text,p_subject text,p_email text,p_assertion text,p_kind text,p_mfa boolean,p_invite_hash text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE b cloud_core.auth_bindings%ROWTYPE; inv cloud_core.auth_invitations%ROWTYPE; principal uuid; sid uuid:=gen_random_uuid(); expires timestamptz;
BEGIN
 IF NOT cloud_core.auth_connection() THEN RAISE EXCEPTION 'Authentication connection required' USING ERRCODE='42501';END IF;
 IF coalesce(p_kind,'') NOT IN ('TENANT','OPERATOR') OR p_mfa IS NULL OR length(coalesce(p_subject,'')) NOT BETWEEN 1 AND 250 OR length(coalesce(p_assertion,'')) NOT BETWEEN 1 AND 250 OR p_email IS NULL OR p_email<>lower(trim(p_email)) OR length(p_email) NOT BETWEEN 3 AND 254 OR NOT EXISTS(SELECT 1 FROM cloud_core.auth_issuers WHERE issuer=p_issuer AND active) OR (p_invite_hash IS NOT NULL AND p_invite_hash !~ '^[0-9a-f]{64}$') THEN RAISE EXCEPTION 'Verified assertion required' USING ERRCODE='28000';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:assertion:'||p_issuer||':'||p_subject,0));
 IF p_invite_hash IS NOT NULL THEN
  IF p_kind<>'TENANT' THEN RAISE EXCEPTION 'Invitation not valid' USING ERRCODE='28000';END IF;
  SELECT * INTO inv FROM cloud_core.auth_invitations WHERE token_hash=p_invite_hash AND issuer=p_issuer AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>clock_timestamp();
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not valid' USING ERRCODE='28000';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||inv.identity_id::text,0));
  SELECT * INTO inv FROM cloud_core.auth_invitations WHERE id=inv.id AND revoked_at IS NULL AND consumed_at IS NULL AND expires_at>clock_timestamp();
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM cloud_core.identities WHERE id=inv.identity_id AND active AND email=p_email) OR NOT EXISTS(SELECT 1 FROM cloud_core.memberships WHERE identity_id=inv.identity_id AND hospital_id=inv.hospital_id AND active) OR (SELECT count(*) FROM cloud_core.memberships WHERE identity_id=inv.identity_id AND active)<>1 OR EXISTS(SELECT 1 FROM cloud_core.auth_bindings WHERE identity_id=inv.identity_id OR (issuer=p_issuer AND subject=p_subject)) THEN RAISE EXCEPTION 'Invitation identity review required' USING ERRCODE='28000';END IF;
  INSERT INTO cloud_core.auth_bindings(issuer,subject,identity_id) VALUES(p_issuer,p_subject,inv.identity_id);
  UPDATE cloud_core.auth_invitations SET consumed_at=clock_timestamp() WHERE id=inv.id;
 END IF;
 SELECT * INTO b FROM cloud_core.auth_bindings WHERE issuer=p_issuer AND subject=p_subject;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unbound identity' USING ERRCODE='28000';END IF;
 IF p_kind='TENANT' THEN
  IF b.identity_id IS NULL OR NOT EXISTS(SELECT 1 FROM cloud_core.identities WHERE id=b.identity_id AND active AND email=p_email) OR NOT EXISTS(SELECT 1 FROM cloud_core.memberships m JOIN cloud_core.hospitals h ON h.id=m.hospital_id WHERE m.identity_id=b.identity_id AND m.active AND h.status IN ('ACTIVE','SUSPENDED','PROVISIONING')) THEN RAISE EXCEPTION 'Identity unavailable' USING ERRCODE='28000';END IF;
  principal:=b.identity_id;expires:=clock_timestamp()+interval '15 minutes';
  INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES(sid,principal,expires);
 ELSE
  IF NOT p_mfa OR b.operator_id IS NULL OR NOT EXISTS(SELECT 1 FROM cloud_core.platform_operators WHERE id=b.operator_id AND active AND email=p_email) THEN RAISE EXCEPTION 'MFA operator binding required' USING ERRCODE='28000';END IF;
  principal:=b.operator_id;expires:=clock_timestamp()+interval '5 minutes';
  INSERT INTO cloud_core.platform_operator_sessions(id,operator_id,expires_at) VALUES(sid,principal,expires);
 END IF;
 INSERT INTO cloud_core.auth_exchange_events(issuer,assertion_id,subject,session_id,kind,mfa_attested) VALUES(p_issuer,p_assertion,p_subject,sid,p_kind,p_mfa);
 RETURN jsonb_build_object('principalId',principal,'sessionId',sid,'expiresAt',expires,'kind',p_kind);
END $$;
CREATE FUNCTION cloud_core.revoke_authenticated_session(p_kind text,p_principal uuid,p_session uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE n int;
BEGIN
 IF NOT cloud_core.auth_connection() THEN RAISE EXCEPTION 'Authentication connection required' USING ERRCODE='42501';END IF;
 IF p_kind='TENANT' THEN
  UPDATE cloud_core.sessions SET revoked_at=clock_timestamp() WHERE id=p_session AND identity_id=p_principal AND revoked_at IS NULL;
 ELSIF p_kind='OPERATOR' THEN
  UPDATE cloud_core.platform_operator_sessions SET revoked_at=clock_timestamp() WHERE id=p_session AND operator_id=p_principal AND revoked_at IS NULL;
 ELSE RAISE EXCEPTION 'Invalid session kind' USING ERRCODE='22023';END IF;
 GET DIAGNOSTICS n=ROW_COUNT;
 RETURN jsonb_build_object('revoked',n=1);
END $$;
REVOKE ALL ON FUNCTION cloud_core.issue_staff_invitation(uuid,uuid,uuid,uuid,text,text,text),cloud_core.exchange_verified_assertion(text,text,text,text,text,boolean,text),cloud_core.revoke_authenticated_session(text,uuid,uuid) FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
GRANT EXECUTE ON FUNCTION cloud_core.issue_staff_invitation(uuid,uuid,uuid,uuid,text,text,text) TO zak_cloud_provision;
GRANT EXECUTE ON FUNCTION cloud_core.exchange_verified_assertion(text,text,text,text,text,boolean,text),cloud_core.revoke_authenticated_session(text,uuid,uuid) TO zak_cloud_auth;
COMMIT;
