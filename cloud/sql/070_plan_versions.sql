-- Immutable price versions; no commercial prices seeded.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.platform_operators ADD COLUMN billing_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION cloud_core.require_billing_operator(p_operator uuid,p_session uuid) RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session);
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_core.platform_operators WHERE id=actor AND billing_enabled AND active) THEN RAISE EXCEPTION 'Billing operator required' USING ERRCODE='42501';END IF;RETURN actor;
END $$;
REVOKE ALL ON FUNCTION cloud_core.require_billing_operator(uuid,uuid) FROM PUBLIC;
CREATE TABLE cloud_core.platform_plan_versions(code text PRIMARY KEY REFERENCES cloud_core.plans(code),family text NOT NULL,revision int NOT NULL CHECK(revision>0),monthly_kobo bigint NOT NULL CHECK(monthly_kobo>0),operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),reference text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(family,revision));
ALTER TABLE cloud_core.platform_plan_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.platform_plan_versions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.platform_plan_versions FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision;
CREATE POLICY provision_plan_version_read ON cloud_core.platform_plan_versions FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection());
CREATE POLICY provision_plan_version_insert ON cloud_core.platform_plan_versions FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection());
CREATE POLICY provision_plan_insert ON cloud_core.plans FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND active AND currency='NGN' AND monthly_minor_units>0);
CREATE FUNCTION cloud_core.publish_plan_version(p_operator uuid,p_session uuid,p_family text,p_name text,p_expected int,p_kobo bigint,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session); rev int; plan_id text;
BEGIN
 IF coalesce(p_family,'') !~ '^[A-Z][A-Z0-9_-]{1,29}$' OR length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 200 OR p_expected IS NULL OR p_expected NOT BETWEEN 0 AND 999999 OR p_kobo IS NULL OR p_kobo NOT BETWEEN 1 AND 999999999999 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Explicit NGN price in kobo and approval required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:plan:'||p_family,0));
 SELECT coalesce(max(revision),0) INTO rev FROM cloud_core.platform_plan_versions WHERE family=p_family;
 IF rev<>p_expected THEN RAISE EXCEPTION 'Plan version conflict' USING ERRCODE='23505';END IF;
 rev:=rev+1;plan_id:=p_family||'_V'||rev;
 INSERT INTO cloud_core.plans(code,name,monthly_minor_units) VALUES(plan_id,trim(p_name),p_kobo);
 INSERT INTO cloud_core.platform_plan_versions(code,family,revision,monthly_kobo,operator_id,session_id,reference) VALUES(plan_id,p_family,rev,p_kobo,actor,p_session,p_reference);
 RETURN jsonb_build_object('code',plan_id,'revision',rev,'monthlyKobo',p_kobo::text,'currency','NGN','existingSubscriptionsChanged',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.publish_plan_version(uuid,uuid,text,text,int,bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.publish_plan_version(uuid,uuid,text,text,int,bigint,text) TO zak_cloud_provision;
COMMIT;
