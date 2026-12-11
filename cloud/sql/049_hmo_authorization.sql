-- Native HMO authorizations with explicit request and independently recorded response.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.hmo_authorizations ADD COLUMN cloud_enrolment_id text,ADD COLUMN cloud_plan_id text,ADD COLUMN cloud_request_id uuid,ADD COLUMN cloud_requested_by text,ADD COLUMN cloud_decided_by text;
ALTER TABLE cloud_emr.hmo_authorizations ADD FOREIGN KEY(hospital_id,cloud_enrolment_id,"patientId","hmoCompanyId",cloud_plan_id) REFERENCES cloud_emr.cloud_hmo_enrolments(hospital_id,id,patient_id,company_id,plan_id) ON DELETE RESTRICT;
ALTER TABLE cloud_emr.hmo_authorizations ADD FOREIGN KEY(hospital_id,cloud_requested_by) REFERENCES cloud_emr.users(hospital_id,id),ADD FOREIGN KEY(hospital_id,cloud_decided_by) REFERENCES cloud_emr.users(hospital_id,id);
ALTER TABLE cloud_emr.hmo_authorizations ADD CHECK(cloud_enrolment_id IS NULL OR (cloud_plan_id IS NOT NULL AND cloud_request_id IS NOT NULL AND cloud_requested_by IS NOT NULL AND "serviceId" IS NOT NULL AND status IN ('PENDING','APPROVED','DENIED','REVOKED')));
CREATE UNIQUE INDEX cloud_hmo_authorization_request ON cloud_emr.hmo_authorizations(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY hmo_auth_read ON cloud_emr.hmo_authorizations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_enrolment_id IS NOT NULL AND cloud_core.hmo_staff() IS NOT NULL);
CREATE POLICY hmo_auth_insert ON cloud_emr.hmo_authorizations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_requested_by=cloud_core.hmo_staff() AND cloud_enrolment_id IS NOT NULL AND status='PENDING' AND cloud_decided_by IS NULL);
CREATE POLICY hmo_auth_update ON cloud_emr.hmo_authorizations FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_enrolment_id IS NOT NULL AND cloud_core.hmo_admin() IS NOT NULL AND status IN ('PENDING','APPROVED')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_enrolment_id IS NOT NULL AND cloud_decided_by=cloud_core.hmo_admin() AND status IN ('APPROVED','DENIED','REVOKED'));
CREATE POLICY hmo_catalog_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND cloud_core.hmo_staff() IS NOT NULL);
CREATE TABLE cloud_emr.cloud_hmo_auth_events(hospital_id uuid NOT NULL,id text NOT NULL,authorization_id text NOT NULL,decision text NOT NULL CHECK(decision IN ('APPROVED','DENIED','REVOKED')),reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 250),notes text NOT NULL,actor_id text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,authorization_id,decision),FOREIGN KEY(hospital_id,authorization_id) REFERENCES cloud_emr.hmo_authorizations(hospital_id,id),FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id));
ALTER TABLE cloud_emr.cloud_hmo_auth_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_hmo_auth_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_hmo_auth_events FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_auth_event_read ON cloud_emr.cloud_hmo_auth_events FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_staff() IS NOT NULL);
CREATE POLICY hmo_auth_event_insert ON cloud_emr.cloud_hmo_auth_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.hmo_admin());
CREATE POLICY hmo_auth_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.hmo_staff() AND action IN ('HMO_AUTH_REQUESTED','HMO_AUTH_DECISION_ATTESTED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.request_hmo_authorization(p_enrolment text,p_service text,p_notes text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_staff(); e cloud_emr.cloud_hmo_enrolments%ROWTYPE; aid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO staff required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Explicit request required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment;
 IF NOT FOUND THEN RAISE EXCEPTION 'Enrolment not found' USING ERRCODE='P0002'; END IF;
 IF NOT cloud_core.current_hmo_eligibility(e.id) THEN RAISE EXCEPTION 'Current eligibility attestation required' USING ERRCODE='23505'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND "isActive") THEN RAISE EXCEPTION 'Active service required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.hmo_authorizations(hospital_id,id,"patientId","hmoCompanyId","membershipNo","serviceId",status,notes,cloud_enrolment_id,cloud_plan_id,cloud_request_id,cloud_requested_by,"updatedAt") VALUES(tenant,aid,e.patient_id,e.company_id,e.membership_no,p_service,'PENDING',p_notes,e.id,e.plan_id,p_request,actor,now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_AUTH_REQUESTED','HmoAuthorization',aid);
 RETURN jsonb_build_object('id',aid,'status','PENDING','sentToInsurer',false,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.attest_hmo_authorization(p_auth text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); a cloud_emr.hmo_authorizations%ROWTYPE; expiry timestamptz; decision text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(p_data,ARRAY['decision','reference','notes','expiresAt']) OR coalesce(p_data->>'decision','') NOT IN ('APPROVED','DENIED','REVOKED') OR NOT cloud_core.rehearsal_text(p_data,'reference',250) OR NOT cloud_core.rehearsal_text(p_data,'notes',4000) THEN RAISE EXCEPTION 'Document external decision and evidence reference' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=p_auth AND cloud_enrolment_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Authorization not found' USING ERRCODE='P0002'; END IF;
 decision:=p_data->>'decision';
 IF (a.status='PENDING' AND decision NOT IN ('APPROVED','DENIED')) OR (a.status='APPROVED' AND decision<>'REVOKED') OR a.status NOT IN ('PENDING','APPROVED') THEN RAISE EXCEPTION 'Authorization transition conflict' USING ERRCODE='23505'; END IF;
 IF decision='APPROVED' THEN
  IF NOT cloud_core.current_hmo_eligibility(a.cloud_enrolment_id) OR coalesce(p_data->>'expiresAt','') !~ '(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'Current eligibility and explicit expiry required' USING ERRCODE='22023'; END IF;
  expiry:=(p_data->>'expiresAt')::timestamptz;
  IF NOT isfinite(expiry) OR expiry<=now() OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_enrolments e JOIN LATERAL(SELECT valid_until FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=e.hospital_id AND v.enrolment_id=e.id ORDER BY seq DESC LIMIT 1) v ON true WHERE e.hospital_id=tenant AND e.id=a.cloud_enrolment_id AND (expiry AT TIME ZONE 'Africa/Lagos')::date<=least(e.valid_until,v.valid_until)) THEN RAISE EXCEPTION 'Authorization expiry outside attested coverage' USING ERRCODE='22023'; END IF;
 ELSIF p_data->'expiresAt' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'No expiry for negative decision' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.hmo_authorizations SET status=decision,cloud_decided_by=actor,"verificationCode"=CASE WHEN decision='APPROVED' THEN p_data->>'reference' ELSE "verificationCode" END,"authorizedAt"=CASE WHEN decision='APPROVED' THEN now() AT TIME ZONE 'UTC' ELSE "authorizedAt" END,"expiresAt"=CASE WHEN decision='APPROVED' THEN expiry AT TIME ZONE 'UTC' ELSE "expiresAt" END,"revokedAt"=CASE WHEN decision='REVOKED' THEN now() AT TIME ZONE 'UTC' ELSE "revokedAt" END,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=a.id AND status=a.status;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Authorization transition conflict' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_emr.cloud_hmo_auth_events(hospital_id,id,authorization_id,decision,reference,notes,actor_id) VALUES(tenant,gen_random_uuid()::text,a.id,decision,p_data->>'reference',p_data->>'notes',actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_AUTH_DECISION_ATTESTED','HmoAuthorization',a.id);
 RETURN jsonb_build_object('id',a.id,'status',decision,'externallyVerified',false,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.read_hmo_authorization(p_auth text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); a cloud_emr.hmo_authorizations%ROWTYPE; history jsonb;
BEGIN
 IF cloud_core.hmo_staff() IS NULL THEN RAISE EXCEPTION 'HMO staff required' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=p_auth AND cloud_enrolment_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Authorization not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id' ORDER BY recorded_at,id),'[]'::jsonb) INTO history FROM cloud_emr.cloud_hmo_auth_events x WHERE hospital_id=tenant AND authorization_id=a.id;
 RETURN jsonb_build_object('authorization',to_jsonb(a)-'hospital_id','history',history,'currentAttestedApproval',a.status='APPROVED' AND a."expiresAt">now() AT TIME ZONE 'UTC' AND cloud_core.current_hmo_eligibility(a.cloud_enrolment_id),'externallyVerified',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.request_hmo_authorization(text,text,text,uuid),cloud_emr.attest_hmo_authorization(text,jsonb),cloud_emr.read_hmo_authorization(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.request_hmo_authorization(text,text,text,uuid),cloud_emr.attest_hmo_authorization(text,jsonb),cloud_emr.read_hmo_authorization(text) TO zak_cloud_runtime;
COMMIT;
