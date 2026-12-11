-- Attested external claim lifecycle; no automated external submission.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY hmo_native_claim_stage_update ON cloud_emr.insurance_claims FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND cloud_core.hmo_admin() IS NOT NULL AND status IN ('DRAFT','SUBMITTED','ACKNOWLEDGED')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND cloud_core.hmo_admin() IS NOT NULL AND status IN ('SUBMITTED','ACKNOWLEDGED','APPROVED','REJECTED') AND "amountReceived" IS NULL);
CREATE FUNCTION cloud_emr.attest_hmo_claim_stage(p_claim text,p_stage text,p_reference text,p_notes text,p_amount numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); c cloud_emr.insurance_claims%ROWTYPE; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF coalesce(p_stage,'') NOT IN ('SUBMITTED','ACKNOWLEDGED','APPROVED','REJECTED') OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'External stage and evidence required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||c."invoiceId",0));
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT ((c.status='DRAFT' AND p_stage='SUBMITTED') OR (c.status='SUBMITTED' AND p_stage IN ('ACKNOWLEDGED','APPROVED','REJECTED')) OR (c.status='ACKNOWLEDGED' AND p_stage IN ('APPROVED','REJECTED'))) THEN RAISE EXCEPTION 'Claim stage conflict' USING ERRCODE='23505'; END IF;
 IF p_stage='APPROVED' THEN
  IF p_amount IS DISTINCT FROM c."claimAmount" THEN RAISE EXCEPTION 'Partial or different adjudication requires separate reconciliation' USING ERRCODE='22023'; END IF;
 ELSIF p_amount IS NOT NULL THEN RAISE EXCEPTION 'No approved amount for this stage' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.insurance_claims SET status=p_stage::cloud_emr."InsuranceClaimStatus","submittedAt"=CASE WHEN p_stage='SUBMITTED' THEN now() AT TIME ZONE 'UTC' ELSE "submittedAt" END,"acknowledgedAt"=CASE WHEN p_stage='ACKNOWLEDGED' THEN now() AT TIME ZONE 'UTC' ELSE "acknowledgedAt" END,"approvedAt"=CASE WHEN p_stage='APPROVED' THEN now() AT TIME ZONE 'UTC' ELSE "approvedAt" END,"rejectionReason"=CASE WHEN p_stage='REJECTED' THEN p_notes ELSE "rejectionReason" END,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status=c.status;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Claim stage conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id) VALUES(tenant,gen_random_uuid()::text,c.id,p_stage,p_reference,p_notes,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CLAIM_STAGE_ATTESTED','InsuranceClaim',c.id);
 RETURN jsonb_build_object('id',c.id,'status',p_stage,'attested',true,'sentToInsurer',false,'externallyVerified',false,'patientBalanceChanged',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.attest_hmo_claim_stage(text,text,text,text,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.attest_hmo_claim_stage(text,text,text,text,numeric) TO zak_cloud_runtime;
COMMIT;
