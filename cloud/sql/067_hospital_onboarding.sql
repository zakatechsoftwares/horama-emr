-- Narrow onboarding control-plane candidate. No tenant activation, credentials or clinical access.
BEGIN;
CREATE ROLE zak_cloud_provision NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION;
SET LOCAL ROLE zak_cloud_owner;
GRANT USAGE ON SCHEMA cloud_core TO zak_cloud_provision;
CREATE TABLE cloud_core.platform_operators(
 id uuid PRIMARY KEY,email text NOT NULL UNIQUE CHECK(email=lower(trim(email)) AND length(email) BETWEEN 3 AND 254),
 active boolean NOT NULL DEFAULT true,created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE cloud_core.platform_operator_sessions(
 id uuid PRIMARY KEY,operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),expires_at timestamptz NOT NULL,
 revoked_at timestamptz,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),CHECK(expires_at>created_at)
);
CREATE TABLE cloud_core.hospital_onboarding(
 hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL UNIQUE,operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),
 requested_slug text NOT NULL,requested_name text NOT NULL,contact_email text NOT NULL,
 requested_plan_code text NOT NULL REFERENCES cloud_core.plans(code),verification_reference text NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(requested_slug ~ '^[a-z0-9][a-z0-9-]{1,62}$'),
 CHECK(length(trim(requested_name)) BETWEEN 1 AND 200),
 CHECK(contact_email=lower(trim(contact_email)) AND length(contact_email) BETWEEN 3 AND 254),
 CHECK(length(trim(verification_reference)) BETWEEN 1 AND 250)
);
CREATE TABLE cloud_core.platform_onboarding_audit(
 id uuid PRIMARY KEY,operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),
 session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 request_id uuid NOT NULL,action text NOT NULL CHECK(action='HOSPITAL_PROVISIONING_REQUESTED'),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(hospital_id,action),FOREIGN KEY(request_id) REFERENCES cloud_core.hospital_onboarding(request_id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['platform_operators','platform_operator_sessions','hospital_onboarding','platform_onboarding_audit'] LOOP
  EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision',t);
 END LOOP;
END $$;
-- New access is restricted to a dedicated login role, not tenant runtime or the old broad control login.
CREATE FUNCTION cloud_core.provision_connection() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT pg_has_role(session_user,'zak_cloud_provision','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_runtime','MEMBER') AND NOT pg_has_role(session_user,'zak_cloud_control','MEMBER')
$$;
REVOKE ALL ON FUNCTION cloud_core.provision_connection() FROM PUBLIC;
CREATE POLICY provision_operator_read ON cloud_core.platform_operators FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection());
CREATE POLICY provision_session_read ON cloud_core.platform_operator_sessions FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection());
CREATE POLICY provision_request_read ON cloud_core.hospital_onboarding FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection());
CREATE POLICY provision_request_insert ON cloud_core.hospital_onboarding FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection());
CREATE POLICY provision_audit_insert ON cloud_core.platform_onboarding_audit FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection());
CREATE POLICY provision_hospital_insert ON cloud_core.hospitals FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND status='PROVISIONING');
CREATE POLICY provision_hospital_read ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=hospitals.id));
CREATE POLICY provision_plan_read ON cloud_core.plans FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND active);
CREATE FUNCTION cloud_core.require_provision_operator(p_operator uuid,p_session uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 IF NOT cloud_core.provision_connection() THEN RAISE EXCEPTION 'Provisioning connection required' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.platform_operators o JOIN cloud_core.platform_operator_sessions s ON s.operator_id=o.id WHERE o.id=p_operator AND o.active AND s.id=p_session AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp()) THEN RAISE EXCEPTION 'Operator session invalid' USING ERRCODE='28000';END IF;
 RETURN p_operator;
END $$;
REVOKE ALL ON FUNCTION cloud_core.require_provision_operator(uuid,uuid) FROM PUBLIC;
CREATE FUNCTION cloud_core.request_hospital_provisioning(p_operator uuid,p_session uuid,p_request uuid,p_slug text,p_name text,p_email text,p_plan text,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); hid uuid:=gen_random_uuid(); existing cloud_core.hospital_onboarding%ROWTYPE; current_status text;
BEGIN
 IF p_request IS NULL OR coalesce(p_slug,'') !~ '^[a-z0-9][a-z0-9-]{1,62}$' OR p_slug IN ('admin','api','app','www','cloud','platform','support','login','auth','billing') OR length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 200 OR p_email IS NULL OR length(p_email)>254 OR p_email<>lower(trim(p_email)) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' OR length(trim(coalesce(p_plan,''))) NOT BETWEEN 1 AND 80 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Valid hospital identity, contact, requested plan and review reference required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:onboarding:'||p_request::text,0));
 SELECT * INTO existing FROM cloud_core.hospital_onboarding WHERE request_id=p_request;
 IF FOUND THEN
  IF existing.operator_id<>actor OR existing.requested_slug<>p_slug OR existing.requested_name<>trim(p_name) OR existing.contact_email<>p_email OR existing.requested_plan_code<>p_plan OR existing.verification_reference<>trim(p_reference) THEN RAISE EXCEPTION 'Provisioning request already used' USING ERRCODE='23505';END IF;
  SELECT status INTO current_status FROM cloud_core.hospitals WHERE id=existing.hospital_id;
  RETURN jsonb_build_object('hospitalId',existing.hospital_id,'slug',existing.requested_slug,'status',current_status,'replayed',true,'administratorCreated',false,'subscriptionCreated',false);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.plans WHERE code=p_plan AND active) THEN RAISE EXCEPTION 'Requested plan unavailable' USING ERRCODE='22023';END IF;
 INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES(hid,p_slug,trim(p_name),'PROVISIONING');
 INSERT INTO cloud_core.hospital_onboarding(hospital_id,request_id,operator_id,requested_slug,requested_name,contact_email,requested_plan_code,verification_reference) VALUES(hid,p_request,actor,p_slug,trim(p_name),p_email,p_plan,trim(p_reference));
 INSERT INTO cloud_core.platform_onboarding_audit(id,operator_id,session_id,hospital_id,request_id,action) VALUES(gen_random_uuid(),actor,p_session,hid,p_request,'HOSPITAL_PROVISIONING_REQUESTED');
 RETURN jsonb_build_object('hospitalId',hid,'slug',p_slug,'status','PROVISIONING','replayed',false,'administratorCreated',false,'subscriptionCreated',false);
END $$;
CREATE FUNCTION cloud_core.read_hospital_provisioning(p_operator uuid,p_session uuid,p_hospital uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); result jsonb;
BEGIN
 SELECT jsonb_build_object('hospitalId',h.id,'slug',h.slug,'name',h.name,'status',h.status,'contactEmail',o.contact_email,'requestedPlanCode',o.requested_plan_code,'requestedAt',o.requested_at) INTO result FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id WHERE o.hospital_id=p_hospital AND o.operator_id=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Onboarding request not found' USING ERRCODE='P0002';END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_core.request_hospital_provisioning(uuid,uuid,uuid,text,text,text,text,text),cloud_core.read_hospital_provisioning(uuid,uuid,uuid) FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
GRANT EXECUTE ON FUNCTION cloud_core.request_hospital_provisioning(uuid,uuid,uuid,text,text,text,text,text),cloud_core.read_hospital_provisioning(uuid,uuid,uuid) TO zak_cloud_provision;
COMMIT;
