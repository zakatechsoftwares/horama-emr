-- 081: repeatable initial service configuration; no real-world clinical readiness certification.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.hospital_initial_setup(
 hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),request_id uuid NOT NULL UNIQUE,profile_revision int NOT NULL CHECK(profile_revision>0),
 registration_service_id text NOT NULL,registration_name text NOT NULL,reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 250),
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(hospital_id,registration_service_id) REFERENCES cloud_emr.services(hospital_id,id)
);
ALTER TABLE cloud_core.hospital_initial_setup ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.hospital_initial_setup FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.hospital_initial_setup FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_auth,zak_cloud_provision;
CREATE POLICY provision_initial_setup_read ON cloud_core.hospital_initial_setup FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection());
CREATE POLICY provision_initial_setup_insert ON cloud_core.hospital_initial_setup FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection());
CREATE POLICY provision_initial_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=services.hospital_id));
CREATE POLICY provision_initial_service_insert ON cloud_emr.services FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND category='REGISTRATION' AND price=0 AND "isActive" AND code='ZC-INITIAL-REG' AND EXISTS(SELECT 1 FROM cloud_core.hospitals h WHERE h.id=services.hospital_id AND h.status='PROVISIONING'));
CREATE FUNCTION cloud_core.configure_initial_hospital(p_operator uuid,p_session uuid,p_hospital uuid,p_revision int,p_name text,p_reference text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); z cloud_core.hospital_initial_setup%ROWTYPE; sid text:=gen_random_uuid()::text;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF p_request IS NULL OR p_revision IS NULL OR p_revision<1 OR length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 200 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Explicit profile revision, free registration service and review required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||p_hospital::text,0));
 SELECT * INTO z FROM cloud_core.hospital_initial_setup WHERE hospital_id=p_hospital;
 IF FOUND THEN
 IF z.request_id<>p_request OR z.profile_revision<>p_revision OR z.registration_name<>trim(p_name) OR z.reference<>trim(p_reference) OR z.operator_id<>actor THEN RAISE EXCEPTION 'Setup already recorded' USING ERRCODE='23505';END IF;
 RETURN jsonb_build_object('hospitalId',p_hospital,'registrationServiceId',z.registration_service_id,'replayed',true,'pilotApproved',false);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='PROVISIONING') OR NOT EXISTS(SELECT 1 FROM cloud_core.hospital_profiles WHERE hospital_id=p_hospital AND revision=p_revision) OR EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=p_hospital) THEN RAISE EXCEPTION 'Empty provisioning hospital and current reviewed profile required' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_emr.services(hospital_id,id,name,code,category,price,"updatedAt") VALUES(p_hospital,sid,trim(p_name),'ZC-INITIAL-REG','REGISTRATION',0,now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_core.hospital_initial_setup(hospital_id,request_id,profile_revision,registration_service_id,registration_name,reference,operator_id,session_id) VALUES(p_hospital,p_request,p_revision,sid,trim(p_name),trim(p_reference),actor,p_session);
 RETURN jsonb_build_object('hospitalId',p_hospital,'registrationServiceId',sid,'replayed',false,'pilotApproved',false,'additionalClinicalConfigurationRequired',true);
END $$;
CREATE OR REPLACE FUNCTION cloud_core.activate_onboarded_hospital(p_operator uuid,p_session uuid,p_hospital uuid,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); n int;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Activation review required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||p_hospital::text,0));
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='PROVISIONING') OR NOT EXISTS(SELECT 1 FROM cloud_core.memberships m JOIN cloud_core.identities i ON i.id=m.identity_id JOIN cloud_core.staff_links l ON l.hospital_id=m.hospital_id AND l.identity_id=m.identity_id JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id WHERE m.hospital_id=p_hospital AND m.role='HOSPITAL_ADMIN' AND m.active AND i.active AND u."isActive" AND u.role='ADMIN') THEN RAISE EXCEPTION 'Provisioning hospital and linked administrator required' USING ERRCODE='23505';END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospital_initial_setup z JOIN cloud_core.hospital_profiles p ON p.hospital_id=z.hospital_id AND p.revision=z.profile_revision JOIN cloud_emr.services s ON s.hospital_id=z.hospital_id AND s.id=z.registration_service_id AND s.category='REGISTRATION' AND s.price=0 AND s."isActive" WHERE z.hospital_id=p_hospital) THEN RAISE EXCEPTION 'Reviewed initial configuration required' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.hospital_activation_events(hospital_id,operator_id,session_id,reference) VALUES(p_hospital,actor,p_session,p_reference);
 UPDATE cloud_core.hospitals SET status='ACTIVE' WHERE id=p_hospital AND status='PROVISIONING';GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Activation conflict' USING ERRCODE='23505';END IF;
 RETURN jsonb_build_object('hospitalId',p_hospital,'status','ACTIVE','subscriptionCreated',false,'clinicalReadinessAttested',true,'initialSetupRecorded',true,'pilotApproved',false);
END $$;

REVOKE ALL ON FUNCTION cloud_core.configure_initial_hospital(uuid,uuid,uuid,int,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.configure_initial_hospital(uuid,uuid,uuid,int,text,text,uuid) TO zak_cloud_provision;
COMMIT;
