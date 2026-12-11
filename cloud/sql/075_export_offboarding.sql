-- Tenant-admin administrative export and offboarding request, not clinical export or destruction.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.export_admin_identity() RETURNS uuid LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT m.identity_id FROM cloud_core.memberships m JOIN cloud_core.identities i ON i.id=m.identity_id JOIN cloud_core.sessions s ON s.identity_id=i.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.staff_links l ON l.hospital_id=m.hospital_id AND l.identity_id=m.identity_id JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id JOIN cloud_core.hospitals h ON h.id=m.hospital_id
 WHERE m.hospital_id=cloud_core.context_hospital() AND m.identity_id=cloud_core.context_identity() AND m.role='HOSPITAL_ADMIN' AND m.active AND i.active AND s.revoked_at IS NULL AND s.expires_at>now() AND u."isActive" AND u.role IN ('ADMIN','PROPRIETOR') AND h.status IN ('ACTIVE','SUSPENDED')
$$;
REVOKE ALL ON FUNCTION cloud_core.export_admin_identity() FROM PUBLIC;
CREATE TABLE cloud_core.hospital_export_events(
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),request_id uuid NOT NULL,identity_id uuid NOT NULL,scope text NOT NULL CHECK(scope='ADMINISTRATIVE_V1'),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(hospital_id,request_id),
 FOREIGN KEY(hospital_id,identity_id) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
CREATE TABLE cloud_core.hospital_offboarding_requests(
 hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),id uuid NOT NULL UNIQUE,requested_by uuid NOT NULL,request_id uuid NOT NULL UNIQUE,reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),authority_reference text NOT NULL CHECK(length(trim(authority_reference)) BETWEEN 1 AND 250),requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),FOREIGN KEY(hospital_id,requested_by) REFERENCES cloud_core.memberships(hospital_id,identity_id)
);
CREATE TABLE cloud_core.hospital_offboarding_reviews(
 hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospital_offboarding_requests(hospital_id),operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 250),notes text NOT NULL CHECK(length(trim(notes)) BETWEEN 1 AND 2000),reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['hospital_export_events','hospital_offboarding_requests','hospital_offboarding_reviews'] LOOP
 EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision',t);
 END LOOP;END $$;
CREATE POLICY tenant_export_insert ON cloud_core.hospital_export_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND identity_id=cloud_core.export_admin_identity());
CREATE POLICY tenant_offboard_insert ON cloud_core.hospital_offboarding_requests FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND requested_by=cloud_core.export_admin_identity());
CREATE POLICY tenant_offboard_read ON cloud_core.hospital_offboarding_requests FOR SELECT TO zak_cloud_owner USING((hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL) OR cloud_core.provision_connection());
CREATE POLICY tenant_offboard_review_read ON cloud_core.hospital_offboarding_reviews FOR SELECT TO zak_cloud_owner USING((hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL) OR cloud_core.provision_connection());
CREATE POLICY provision_offboard_review_insert ON cloud_core.hospital_offboarding_reviews FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection());
CREATE POLICY export_profile_read ON cloud_core.hospital_profiles FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY export_subscription_read ON cloud_core.subscriptions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY export_invoice_read ON cloud_core.subscription_invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY export_receipt_read ON cloud_core.subscription_receipts FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY export_settings_read ON cloud_core.hospital_settings FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE FUNCTION cloud_core.export_hospital_administration(p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.export_admin_identity(); h uuid:=cloud_core.context_hospital(); profile_data jsonb; settings jsonb; invoices jsonb; receipts jsonb; sub jsonb; hospital jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF p_request IS NULL THEN RAISE EXCEPTION 'Unique export request required' USING ERRCODE='22023';END IF;
 -- Scope and bounds: no patient/staff identifiers, credentials, clinical records or bank references.
 IF (SELECT count(*) FROM cloud_core.subscription_invoices WHERE hospital_id=h)>1200 OR (SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id=h)>1200 THEN RAISE EXCEPTION 'Large export requires reviewed pagination' USING ERRCODE='23505';END IF;
 SELECT jsonb_build_object('id',id,'slug',slug,'name',name,'status',status) INTO hospital FROM cloud_core.hospitals WHERE id=h;
 SELECT jsonb_build_object('revision',revision,'profile',profile) INTO profile_data FROM cloud_core.hospital_profiles WHERE hospital_id=h;
 SELECT coalesce(jsonb_object_agg(setting_key,setting_value),'{}'::jsonb) INTO settings FROM cloud_core.hospital_settings WHERE hospital_id=h;
 SELECT jsonb_build_object('planCode',plan_code,'status',status,'periodStart',period_start,'periodEnd',period_end) INTO sub FROM cloud_core.subscriptions WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('invoiceId',id,'planCode',plan_code,'periodStart',period_start,'periodEnd',period_end,'amountKobo',amount_kobo::text,'currency',currency,'issuedAt',issued_at) ORDER BY period_start,id),'[]'::jsonb) INTO invoices FROM cloud_core.subscription_invoices WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('receiptId',id,'invoiceId',invoice_id,'amountKobo',amount_kobo::text,'recordedAt',recorded_at) ORDER BY recorded_at,id),'[]'::jsonb) INTO receipts FROM cloud_core.subscription_receipts WHERE hospital_id=h;
 INSERT INTO cloud_core.hospital_export_events(hospital_id,request_id,identity_id,scope) VALUES(h,p_request,actor,'ADMINISTRATIVE_V1');
 RETURN jsonb_build_object('format','ADMINISTRATIVE_V1','exportedAt',clock_timestamp(),'hospital',hospital,'profile',profile_data,'settings',settings,'subscription',sub,'invoices',invoices,'receipts',receipts,'clinicalRecordsIncluded',false,'completeHospitalExport',false);
END $$;
CREATE FUNCTION cloud_core.request_hospital_offboarding(p_reason text,p_reference text,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.export_admin_identity(); h uuid:=cloud_core.context_hospital(); rid uuid:=gen_random_uuid();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF p_req IS NULL OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 2000 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Explicit request and authority reference required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||h::text,0));
 INSERT INTO cloud_core.hospital_offboarding_requests(hospital_id,id,requested_by,request_id,reason,authority_reference) VALUES(h,rid,actor,p_req,trim(p_reason),trim(p_reference));
 RETURN jsonb_build_object('id',rid,'hospitalId',h,'status','REQUESTED','hospitalStatusChanged',false,'dataDeleted',false,'clinicalExportRequired',true);
END $$;
CREATE FUNCTION cloud_core.acknowledge_hospital_offboarding(p_operator uuid,p_session uuid,p_hospital uuid,p_ref text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session);
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF length(trim(coalesce(p_ref,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Review evidence required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||p_hospital::text,0));
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospital_offboarding_requests WHERE hospital_id=p_hospital) THEN RAISE EXCEPTION 'Offboarding request not found' USING ERRCODE='P0002';END IF;
 INSERT INTO cloud_core.hospital_offboarding_reviews(hospital_id,operator_id,session_id,reference,notes) VALUES(p_hospital,actor,p_session,trim(p_ref),trim(p_notes));
 RETURN jsonb_build_object('hospitalId',p_hospital,'status','ACKNOWLEDGED_PENDING_EXPORT_AND_RETENTION_REVIEW','dataDeleted',false,'hospitalStatusChanged',false,'clinicalExportRequired',true);
END $$;
CREATE FUNCTION cloud_core.read_hospital_offboarding() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.export_admin_identity(); h uuid:=cloud_core.context_hospital(); r cloud_core.hospital_offboarding_requests%ROWTYPE; reviewed boolean;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 SELECT * INTO r FROM cloud_core.hospital_offboarding_requests WHERE hospital_id=h;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','NOT_REQUESTED');END IF;
 SELECT EXISTS(SELECT 1 FROM cloud_core.hospital_offboarding_reviews WHERE hospital_id=h) INTO reviewed;
 RETURN jsonb_build_object('id',r.id,'requestedAt',r.requested_at,'status',CASE WHEN reviewed THEN 'ACKNOWLEDGED_PENDING_EXPORT_AND_RETENTION_REVIEW' ELSE 'REQUESTED' END,'clinicalExportRequired',true,'dataDeleted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.export_hospital_administration(uuid),cloud_core.request_hospital_offboarding(text,text,uuid),cloud_core.acknowledge_hospital_offboarding(uuid,uuid,uuid,text,text),cloud_core.read_hospital_offboarding() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.export_hospital_administration(uuid),cloud_core.request_hospital_offboarding(text,text,uuid),cloud_core.read_hospital_offboarding() TO zak_cloud_runtime;
GRANT EXECUTE ON FUNCTION cloud_core.acknowledge_hospital_offboarding(uuid,uuid,uuid,text,text) TO zak_cloud_provision;
-- Retire the old broad prototype connection AFTER its legacy CI tests. New control functions use provision only.
REVOKE ALL ON ALL TABLES IN SCHEMA cloud_core,cloud_emr,cloud_clinical FROM zak_cloud_control;
REVOKE ALL ON SCHEMA cloud_core,cloud_emr,cloud_clinical FROM zak_cloud_control;
COMMIT;
