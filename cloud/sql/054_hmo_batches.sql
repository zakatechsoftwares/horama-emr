-- Provider-neutral claim batch preparation, no network submission.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_hmo_batches(hospital_id uuid NOT NULL,id text NOT NULL,company_id text NOT NULL,request_id uuid NOT NULL,format_version text NOT NULL CHECK(format_version='ZAK-HMO-CLAIMS-V1'),payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='array'),created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,request_id),FOREIGN KEY(hospital_id,company_id) REFERENCES cloud_emr.hmo_companies(hospital_id,id),FOREIGN KEY(hospital_id,created_by) REFERENCES cloud_emr.users(hospital_id,id));
ALTER TABLE cloud_emr.cloud_hmo_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_hmo_batches FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_hmo_batches FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_batch_read ON cloud_emr.cloud_hmo_batches FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_batch_insert ON cloud_emr.cloud_hmo_batches FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND created_by=cloud_core.hmo_admin());
CREATE FUNCTION cloud_emr.prepare_hmo_claim_batch(p_company text,p_claims jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); bid text:=gen_random_uuid()::text; v jsonb; payload jsonb; item_count int; matched int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR jsonb_typeof(p_claims) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Explicit claim list and request required' USING ERRCODE='22023'; END IF;
 item_count:=jsonb_array_length(p_claims);
 IF item_count NOT BETWEEN 1 AND 50 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_claims) x WHERE jsonb_typeof(x)<>'string' OR length(x#>>'{}') NOT BETWEEN 1 AND 128) OR (SELECT count(DISTINCT x) FROM jsonb_array_elements_text(p_claims) x)<>item_count THEN RAISE EXCEPTION 'Unique claim IDs required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.hmo_companies WHERE hospital_id=tenant AND id=p_company AND cloud_code IS NOT NULL AND "isActive") THEN RAISE EXCEPTION 'Active company not found' USING ERRCODE='P0002'; END IF;
 -- Lock all source invoices in deterministic order to serialize claim state transitions.
 FOR v IN SELECT to_jsonb(q) FROM (SELECT c."invoiceId" AS invoice_id FROM cloud_emr.insurance_claims c WHERE c.hospital_id=tenant AND c.id IN (SELECT jsonb_array_elements_text(p_claims)) ORDER BY c."invoiceId") q LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||(v->>'invoice_id'),0));
 END LOOP;
 SELECT count(*),coalesce(jsonb_agg(jsonb_build_object('claimId',c.id,'memberNo',e.membership_no,'memberSuffix',e.member_suffix,'planCode',p.code,'serviceId',s.service_id,'serviceDate',s.service_date,'authCode',c."authCode",'amount',s.covered::text,'currency','NGN') ORDER BY c.id),'[]'::jsonb) INTO matched,payload
 FROM cloud_emr.insurance_claims c JOIN cloud_emr.cloud_hmo_claim_snapshot s ON s.hospital_id=c.hospital_id AND s.claim_id=c.id JOIN cloud_emr.cloud_hmo_enrolments e ON e.hospital_id=s.hospital_id AND e.id=s.enrolment_id JOIN cloud_emr.cloud_hmo_plans p ON p.hospital_id=e.hospital_id AND p.id=e.plan_id
 WHERE c.hospital_id=tenant AND c."hmoCompanyId"=p_company AND c.notes='CLOUD_HMO_CLAIM' AND c.status='DRAFT' AND c.id IN (SELECT jsonb_array_elements_text(p_claims));
 IF matched<>item_count THEN RAISE EXCEPTION 'All claims must be eligible same-company drafts' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_batches(hospital_id,id,company_id,request_id,format_version,payload,created_by) VALUES(tenant,bid,p_company,p_request,'ZAK-HMO-CLAIMS-V1',payload,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CLAIM_BATCH_PREPARED','CloudHmoBatch',bid);
 RETURN jsonb_build_object('id',bid,'format','ZAK-HMO-CLAIMS-V1','claims',payload,'status','PREPARED','sentToInsurer',false,'providerSchemaValidated',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.prepare_hmo_claim_batch(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.prepare_hmo_claim_batch(text,jsonb,uuid) TO zak_cloud_runtime;
COMMIT;
