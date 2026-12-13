BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.staff_access_changes(
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 hospital_id uuid NOT NULL,identity_id uuid NOT NULL,staff_id text NOT NULL,
 actor uuid NOT NULL,paused boolean NOT NULL,changed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(hospital_id,identity_id) REFERENCES cloud_core.memberships(hospital_id,identity_id),
 FOREIGN KEY(hospital_id,actor) REFERENCES cloud_core.memberships(hospital_id,identity_id),CHECK(actor<>identity_id));
CREATE INDEX staff_access_latest ON cloud_core.staff_access_changes(hospital_id,identity_id,seq DESC);
REVOKE ALL ON cloud_core.staff_access_changes FROM PUBLIC,zak_cloud_runtime,zak_cloud_auth,zak_cloud_provision;
ALTER TABLE cloud_core.staff_access_changes ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.staff_access_changes FORCE ROW LEVEL SECURITY;
CREATE POLICY access_owner ON cloud_core.staff_access_changes TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor=cloud_core.export_admin_identity());
CREATE FUNCTION cloud_core.staff_workspace_allowed() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
 SELECT NOT coalesce((SELECT paused FROM cloud_core.staff_access_changes WHERE hospital_id=cloud_core.context_hospital() AND identity_id=cloud_core.context_identity() ORDER BY seq DESC LIMIT 1),false)
$$;
REVOKE ALL ON FUNCTION cloud_core.staff_workspace_allowed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.staff_workspace_allowed() TO zak_cloud_runtime;
CREATE POLICY staff_workspace_gate ON cloud_core.memberships AS RESTRICTIVE FOR SELECT TO zak_cloud_runtime USING(cloud_core.staff_workspace_allowed());
CREATE FUNCTION cloud_core.staff_holds() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 IF cloud_core.export_admin_identity() IS NULL THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501';END IF;
 RETURN (SELECT coalesce(jsonb_agg(staff_id),'[]'::jsonb) FROM (SELECT DISTINCT ON(identity_id) staff_id,paused FROM cloud_core.staff_access_changes WHERE hospital_id=cloud_core.context_hospital() ORDER BY identity_id,seq DESC) q WHERE paused);
END $$;
CREATE FUNCTION cloud_core.set_staff_hold(target text,hold boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital();a uuid:=cloud_core.export_admin_identity();e cloud_core.platform_staff_events%ROWTYPE;
BEGIN
 IF a IS NULL OR NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN RAISE EXCEPTION 'Active administrator required' USING ERRCODE='42501';END IF;
 IF hold IS NULL OR length(coalesce(target,'')) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Invalid request' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(h::text||target,0));
 SELECT * INTO e FROM cloud_core.platform_staff_events WHERE hospital_id=h AND staff_id=target ORDER BY recorded_at DESC,id DESC LIMIT 1;
 IF NOT FOUND OR e.action<>'LINKED' OR e.identity_id=a OR e.native_role IN ('ADMIN','PROPRIETOR') THEN RAISE EXCEPTION 'Linked non-admin required' USING ERRCODE='P0002';END IF;
 IF hold IS DISTINCT FROM coalesce((SELECT paused FROM cloud_core.staff_access_changes WHERE hospital_id=h AND identity_id=e.identity_id ORDER BY seq DESC LIMIT 1),false) THEN
 INSERT INTO cloud_core.staff_access_changes(hospital_id,identity_id,staff_id,actor,paused) VALUES(h,e.identity_id,target,a,hold);
 END IF;
 RETURN jsonb_build_object('paused',hold);
END $$;
REVOKE ALL ON FUNCTION cloud_core.staff_holds(),cloud_core.set_staff_hold(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.staff_holds(),cloud_core.set_staff_hold(text,boolean) TO zak_cloud_runtime;
COMMIT;
