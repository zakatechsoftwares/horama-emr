-- Operator-assisted identity linking; no credential issuance or self-service registration.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.owned_onboarding(p_operator uuid,p_hospital uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
 SELECT cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=p_hospital AND o.operator_id=p_operator)
$$;
REVOKE ALL ON FUNCTION cloud_core.owned_onboarding(uuid,uuid) FROM PUBLIC;
CREATE TABLE cloud_core.platform_staff_events(
 id uuid PRIMARY KEY,request_id uuid NOT NULL UNIQUE,hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),
 identity_id uuid NOT NULL,staff_id text NOT NULL,action text NOT NULL CHECK(action IN ('LINKED','DEACTIVATED')),native_role text NOT NULL,reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 250),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(hospital_id,identity_id) REFERENCES cloud_core.memberships(hospital_id,identity_id),FOREIGN KEY(hospital_id,staff_id) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE TABLE cloud_core.hospital_activation_events(hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 250),activated_at timestamptz NOT NULL DEFAULT clock_timestamp());
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['platform_staff_events','hospital_activation_events'] LOOP
 EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision',t);
 EXECUTE format('CREATE POLICY provision_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection())',t);
 EXECUTE format('CREATE POLICY provision_insert ON cloud_core.%I FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection())',t);
 END LOOP;END $$;
-- Separate restricted connection only; all externally callable routines check operator ownership.
CREATE POLICY provision_identity_read ON cloud_core.identities FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND active);
CREATE POLICY provision_membership_read ON cloud_core.memberships FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=memberships.hospital_id));
CREATE POLICY provision_membership_insert ON cloud_core.memberships FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND active AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=memberships.hospital_id));
CREATE POLICY provision_membership_disable ON cloud_core.memberships FOR UPDATE TO zak_cloud_owner USING(cloud_core.provision_connection() AND active AND role<>'HOSPITAL_ADMIN' AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=memberships.hospital_id)) WITH CHECK(cloud_core.provision_connection() AND NOT active AND role<>'HOSPITAL_ADMIN');
CREATE POLICY provision_staff_link_read ON cloud_core.staff_links FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=staff_links.hospital_id));
CREATE POLICY provision_staff_link_insert ON cloud_core.staff_links FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=staff_links.hospital_id));
CREATE POLICY provision_native_staff_read ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=users.hospital_id));
CREATE POLICY provision_native_staff_insert ON cloud_emr.users FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND "isActive" AND "passwordHash"='DISABLED-NOT-A-PASSWORD-HASH' AND NOT "canApproveFinance" AND NOT "isHeadOfCadre" AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=users.hospital_id));
CREATE POLICY provision_native_staff_disable ON cloud_emr.users FOR UPDATE TO zak_cloud_owner USING(cloud_core.provision_connection() AND "isActive" AND role NOT IN ('ADMIN','PROPRIETOR') AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=users.hospital_id)) WITH CHECK(cloud_core.provision_connection() AND NOT "isActive" AND role NOT IN ('ADMIN','PROPRIETOR'));
CREATE POLICY provision_hospital_activate ON cloud_core.hospitals FOR UPDATE TO zak_cloud_owner USING(cloud_core.provision_connection() AND status='PROVISIONING' AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=hospitals.id)) WITH CHECK(cloud_core.provision_connection() AND status='ACTIVE' AND EXISTS(SELECT 1 FROM cloud_core.hospital_activation_events a WHERE a.hospital_id=hospitals.id));
CREATE FUNCTION cloud_core.link_onboarded_staff(p_operator uuid,p_session uuid,p_hospital uuid,p_identity uuid,p_data jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); h cloud_core.hospitals%ROWTYPE; i cloud_core.identities%ROWTYPE; native text; member_role text; sid text:=gen_random_uuid()::text;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Onboarded hospital not found' USING ERRCODE='P0002';END IF;
 IF p_request IS NULL OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['email','firstName','lastName','role','reference']) OR NOT cloud_core.rehearsal_text(p_data,'firstName',100) OR NOT cloud_core.rehearsal_text(p_data,'lastName',100) OR NOT cloud_core.rehearsal_text(p_data,'email',254) OR NOT cloud_core.rehearsal_text(p_data,'reference',250) THEN RAISE EXCEPTION 'Explicit identity and verification evidence required' USING ERRCODE='22023';END IF;
 native:=p_data->>'role';
 member_role:=CASE native WHEN 'ADMIN' THEN 'HOSPITAL_ADMIN' WHEN 'DOCTOR' THEN 'CLINICIAN' WHEN 'NURSE' THEN 'NURSE' WHEN 'RECEPTIONIST' THEN 'STAFF' WHEN 'CASHIER' THEN 'STAFF' WHEN 'PHARMACIST' THEN 'STAFF' WHEN 'LAB_SCIENTIST' THEN 'STAFF' WHEN 'LAB_TECHNICIAN' THEN 'STAFF' WHEN 'PHYSIOTHERAPIST' THEN 'STAFF' END;
 IF member_role IS NULL THEN RAISE EXCEPTION 'Unsupported role' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||p_hospital::text,0));
 SELECT * INTO h FROM cloud_core.hospitals WHERE id=p_hospital;
 IF h.status NOT IN ('PROVISIONING','ACTIVE') THEN RAISE EXCEPTION 'Hospital unavailable' USING ERRCODE='23505';END IF;
 IF native='ADMIN' AND (h.status<>'PROVISIONING' OR EXISTS(SELECT 1 FROM cloud_core.memberships WHERE hospital_id=h.id AND role='HOSPITAL_ADMIN')) THEN RAISE EXCEPTION 'Only first administrator bootstrap supported' USING ERRCODE='23505';END IF;
 IF native<>'ADMIN' AND h.status<>'ACTIVE' THEN RAISE EXCEPTION 'Hospital activation required before staff linking' USING ERRCODE='23505';END IF;
 SELECT * INTO i FROM cloud_core.identities WHERE id=p_identity AND active AND email=p_data->>'email';
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching existing identity not found' USING ERRCODE='P0002';END IF;
 INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES(h.id,i.id,member_role);
 INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES(h.id,sid,'ZC-'||sid,i.email,'DISABLED-NOT-A-PASSWORD-HASH',trim(p_data->>'firstName'),trim(p_data->>'lastName'),native::cloud_emr."UserRole",now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES(h.id,i.id,sid);
 INSERT INTO cloud_core.platform_staff_events(id,request_id,hospital_id,operator_id,session_id,identity_id,staff_id,action,native_role,reference) VALUES(gen_random_uuid(),p_request,h.id,actor,p_session,i.id,sid,'LINKED',native,p_data->>'reference');
 RETURN jsonb_build_object('staffId',sid,'identityId',i.id,'hospitalId',h.id,'role',native,'credentialsIssued',false,'emailVerifiedBySystem',false);
END $$;
CREATE FUNCTION cloud_core.activate_onboarded_hospital(p_operator uuid,p_session uuid,p_hospital uuid,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); n int;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Activation review required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||p_hospital::text,0));
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='PROVISIONING') OR NOT EXISTS(SELECT 1 FROM cloud_core.memberships m JOIN cloud_core.identities i ON i.id=m.identity_id JOIN cloud_core.staff_links l ON l.hospital_id=m.hospital_id AND l.identity_id=m.identity_id JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id WHERE m.hospital_id=p_hospital AND m.role='HOSPITAL_ADMIN' AND m.active AND i.active AND u."isActive" AND u.role='ADMIN') THEN RAISE EXCEPTION 'Provisioning hospital and linked administrator required' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.hospital_activation_events(hospital_id,operator_id,session_id,reference) VALUES(p_hospital,actor,p_session,p_reference);
 UPDATE cloud_core.hospitals SET status='ACTIVE' WHERE id=p_hospital AND status='PROVISIONING';GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Activation conflict' USING ERRCODE='23505';END IF;
 RETURN jsonb_build_object('hospitalId',p_hospital,'status','ACTIVE','subscriptionCreated',false,'clinicalReadinessAttested',true);
END $$;
CREATE FUNCTION cloud_core.deactivate_onboarded_staff(p_operator uuid,p_session uuid,p_hospital uuid,p_identity uuid,p_reference text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); u cloud_emr.users%ROWTYPE; n int;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF p_request IS NULL OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Explicit handover/access removal review required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||p_hospital::text,0));
 SELECT x.* INTO u FROM cloud_emr.users x JOIN cloud_core.staff_links l ON l.hospital_id=x.hospital_id AND l.staff_id=x.id JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id WHERE x.hospital_id=p_hospital AND l.identity_id=p_identity AND m.active AND m.role<>'HOSPITAL_ADMIN' AND x."isActive" AND x.role NOT IN ('ADMIN','PROPRIETOR');
 IF NOT FOUND THEN RAISE EXCEPTION 'Active non-administrator staff member not found' USING ERRCODE='P0002';END IF;
 UPDATE cloud_core.memberships SET active=false WHERE hospital_id=p_hospital AND identity_id=p_identity AND active;GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Membership conflict' USING ERRCODE='23505';END IF;
 UPDATE cloud_emr.users SET "isActive"=false,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=p_hospital AND id=u.id AND "isActive";GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Staff conflict' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.platform_staff_events(id,request_id,hospital_id,operator_id,session_id,identity_id,staff_id,action,native_role,reference) VALUES(gen_random_uuid(),p_request,p_hospital,actor,p_session,p_identity,u.id,'DEACTIVATED',u.role::text,p_reference);
 RETURN jsonb_build_object('hospitalId',p_hospital,'staffId',u.id,'active',false,'globalIdentityDisabled',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.link_onboarded_staff(uuid,uuid,uuid,uuid,jsonb,uuid),cloud_core.activate_onboarded_hospital(uuid,uuid,uuid,text),cloud_core.deactivate_onboarded_staff(uuid,uuid,uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.link_onboarded_staff(uuid,uuid,uuid,uuid,jsonb,uuid),cloud_core.activate_onboarded_hospital(uuid,uuid,uuid,text),cloud_core.deactivate_onboarded_staff(uuid,uuid,uuid,uuid,text,uuid) TO zak_cloud_provision;
COMMIT;
