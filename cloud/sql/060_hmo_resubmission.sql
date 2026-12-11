-- Append-only evidence corrections and attested resubmission. Original invoice, claim amount, authorization and service snapshot immutable.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.insurance_claims ADD COLUMN cloud_submission_attempt int NOT NULL DEFAULT 1 CHECK(cloud_submission_attempt BETWEEN 1 AND 100);
ALTER TABLE cloud_emr.cloud_hmo_claim_events ADD COLUMN attempt int NOT NULL DEFAULT 1 CHECK(attempt BETWEEN 1 AND 100);
DO $$ DECLARE n int;k text;BEGIN
 SELECT count(*),min(conname) INTO n,k FROM pg_constraint WHERE conrelid='cloud_emr.cloud_hmo_claim_events'::regclass AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (hospital_id, claim_id, stage)';
 IF n<>1 THEN RAISE EXCEPTION 'Unexpected claim event uniqueness';END IF;
 EXECUTE format('ALTER TABLE cloud_emr.cloud_hmo_claim_events DROP CONSTRAINT %I',k);
END $$;
ALTER TABLE cloud_emr.cloud_hmo_claim_events ADD UNIQUE(hospital_id,claim_id,attempt,stage);
CREATE TABLE cloud_emr.cloud_hmo_claim_revisions(hospital_id uuid NOT NULL,claim_id text NOT NULL,attempt int NOT NULL CHECK(attempt BETWEEN 2 AND 100),previous_attempt int NOT NULL CHECK(previous_attempt=attempt-1),prior_rejection_reference text NOT NULL,prior_rejection_reason text NOT NULL,correction_reference text NOT NULL CHECK(length(trim(correction_reference)) BETWEEN 1 AND 250),correction_notes text NOT NULL CHECK(length(trim(correction_notes)) BETWEEN 1 AND 4000),resubmission_reference text NOT NULL CHECK(length(trim(resubmission_reference)) BETWEEN 1 AND 250),actor_id text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(hospital_id,claim_id,attempt),UNIQUE(hospital_id,claim_id,resubmission_reference),FOREIGN KEY(hospital_id,claim_id) REFERENCES cloud_emr.insurance_claims(hospital_id,id),FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id));
ALTER TABLE cloud_emr.cloud_hmo_claim_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_hmo_claim_revisions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_hmo_claim_revisions FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_revision_read ON cloud_emr.cloud_hmo_claim_revisions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_staff() IS NOT NULL);
CREATE POLICY hmo_revision_insert ON cloud_emr.cloud_hmo_claim_revisions FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.hmo_admin() AND EXISTS(SELECT 1 FROM cloud_emr.insurance_claims c WHERE c.hospital_id=cloud_hmo_claim_revisions.hospital_id AND c.id=cloud_hmo_claim_revisions.claim_id AND c.status='REJECTED' AND c."amountReceived" IS NULL AND c.cloud_submission_attempt=cloud_hmo_claim_revisions.previous_attempt));
CREATE POLICY hmo_resubmit_update ON cloud_emr.insurance_claims FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND status='REJECTED' AND "amountReceived" IS NULL AND cloud_core.hmo_admin() IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND status='SUBMITTED' AND "amountReceived" IS NULL AND "rejectionReason" IS NULL AND cloud_core.hmo_admin() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_claim_revisions r WHERE r.hospital_id=insurance_claims.hospital_id AND r.claim_id=insurance_claims.id AND r.attempt=insurance_claims.cloud_submission_attempt));
CREATE POLICY hmo_revision_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.hmo_admin() AND action='HMO_CLAIM_RESUBMISSION_ATTESTED' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.resubmit_hmo_claim(p_claim text,p_expected_attempt int,p_correction_ref text,p_notes text,p_submission_ref text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); c cloud_emr.insurance_claims%ROWTYPE; s cloud_emr.cloud_hmo_claim_snapshot%ROWTYPE; i cloud_emr.invoices%ROWTYPE; rejection cloud_emr.cloud_hmo_claim_events%ROWTYPE; next_attempt int; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF p_expected_attempt IS NULL OR p_expected_attempt NOT BETWEEN 1 AND 99 OR length(trim(coalesce(p_correction_ref,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 OR length(trim(coalesce(p_submission_ref,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Explicit correction, revision and external submission evidence required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||c."invoiceId",0));
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF c.status<>'REJECTED' OR c."amountReceived" IS NOT NULL OR c.cloud_submission_attempt<>p_expected_attempt OR EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_partial_adjudications WHERE hospital_id=tenant AND claim_id=c.id) THEN RAISE EXCEPTION 'Rejected unpaid claim and current attempt required' USING ERRCODE='23505'; END IF;
 SELECT * INTO rejection FROM cloud_emr.cloud_hmo_claim_events WHERE hospital_id=tenant AND claim_id=c.id AND attempt=c.cloud_submission_attempt AND stage='REJECTED';
 IF NOT FOUND OR rejection.notes IS DISTINCT FROM c."rejectionReason" OR rejection.reference=p_submission_ref OR EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_claim_events WHERE hospital_id=tenant AND claim_id=c.id AND stage='SUBMITTED' AND reference=p_submission_ref) THEN RAISE EXCEPTION 'Current rejection and unique resubmission evidence required' USING ERRCODE='23505'; END IF;
 SELECT * INTO s FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND claim_id=c.id;
 IF NOT FOUND OR c."claimAmount"<>s.covered THEN RAISE EXCEPTION 'Immutable claim snapshot mismatch' USING ERRCODE='23505'; END IF;
 SELECT * INTO i FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=c."invoiceId" AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE';
 IF NOT FOUND OR i."patientId"<>s.patient_id OR i.status NOT IN ('ISSUED','PARTIAL') OR i."netAmount"<>s.gross OR i."totalAmount"<>s.gross OR i.discount<>0 OR i."paidAmount"<>s.copay OR i."balanceDue"<>s.covered OR (SELECT coalesce(sum(amount),0) FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id)<>s.copay OR EXISTS(SELECT 1 FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id AND (method NOT IN ('CASH','POS','BANK_TRANSFER') OR amount<=0)) OR (SELECT count(*) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id)<>1 OR NOT EXISTS(SELECT 1 FROM cloud_emr.invoice_lines l WHERE l.hospital_id=tenant AND l.id=s.invoice_line_id AND l."invoiceId"=i.id AND l."serviceId"=s.service_id AND l."totalPrice"=s.gross AND l."unitPrice"=s.gross AND l.quantity=1 AND l."approvalStatus"='APPROVED' AND l."hmoAuthorizationId" IS NOT DISTINCT FROM s.authorization_id) THEN RAISE EXCEPTION 'Source financial ledger changed' USING ERRCODE='23505'; END IF;
 next_attempt:=p_expected_attempt+1;
 INSERT INTO cloud_emr.cloud_hmo_claim_revisions(hospital_id,claim_id,attempt,previous_attempt,prior_rejection_reference,prior_rejection_reason,correction_reference,correction_notes,resubmission_reference,actor_id) VALUES(tenant,c.id,next_attempt,p_expected_attempt,rejection.reference,rejection.notes,p_correction_ref,p_notes,p_submission_ref,actor);
 UPDATE cloud_emr.insurance_claims SET status='SUBMITTED',cloud_submission_attempt=next_attempt,"submittedAt"=now() AT TIME ZONE 'UTC',"acknowledgedAt"=NULL,"approvedAt"=NULL,"rejectionReason"=NULL,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status='REJECTED' AND cloud_submission_attempt=p_expected_attempt;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Resubmission conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id,attempt) VALUES(tenant,gen_random_uuid()::text,c.id,'SUBMITTED',p_submission_ref,p_notes,actor,next_attempt);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CLAIM_RESUBMISSION_ATTESTED','InsuranceClaim',c.id);
 RETURN jsonb_build_object('id',c.id,'status','SUBMITTED','submissionAttempt',next_attempt,'invoiceId',c."invoiceId",'claimAmount',c."claimAmount"::text,'sentToInsurer',false,'externallyVerified',false,'patientBalanceChanged',false);
END $$;
CREATE FUNCTION cloud_emr.read_hmo_claim_revisions(p_claim text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); rev jsonb;
BEGIN
 IF cloud_core.hmo_staff() IS NULL THEN RAISE EXCEPTION 'HMO staff required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM') THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(r)-'hospital_id' ORDER BY attempt),'[]'::jsonb) INTO rev FROM cloud_emr.cloud_hmo_claim_revisions r WHERE hospital_id=tenant AND claim_id=p_claim;
 RETURN jsonb_build_object('claimId',p_claim,'revisions',rev);
END $$;
CREATE FUNCTION cloud_emr.attest_hmo_claim_stage_attempt(p_claim text,p_expected_attempt int,p_stage text,p_reference text,p_notes text,p_amount numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); c cloud_emr.insurance_claims%ROWTYPE; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF coalesce(p_stage,'') NOT IN ('SUBMITTED','ACKNOWLEDGED','APPROVED','REJECTED') OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'External stage and evidence required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||c."invoiceId",0));
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF p_expected_attempt IS DISTINCT FROM c.cloud_submission_attempt THEN RAISE EXCEPTION 'Stale submission attempt' USING ERRCODE='23505'; END IF;
 IF NOT ((c.status='DRAFT' AND p_stage='SUBMITTED') OR (c.status='SUBMITTED' AND p_stage IN ('ACKNOWLEDGED','APPROVED','REJECTED')) OR (c.status='ACKNOWLEDGED' AND p_stage IN ('APPROVED','REJECTED'))) THEN RAISE EXCEPTION 'Claim stage conflict' USING ERRCODE='23505'; END IF;
 IF p_stage='APPROVED' THEN
  IF p_amount IS DISTINCT FROM c."claimAmount" THEN RAISE EXCEPTION 'Partial or different adjudication requires separate reconciliation' USING ERRCODE='22023'; END IF;
 ELSIF p_amount IS NOT NULL THEN RAISE EXCEPTION 'No approved amount for this stage' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.insurance_claims SET status=p_stage::cloud_emr."InsuranceClaimStatus","submittedAt"=CASE WHEN p_stage='SUBMITTED' THEN now() AT TIME ZONE 'UTC' ELSE "submittedAt" END,"acknowledgedAt"=CASE WHEN p_stage='ACKNOWLEDGED' THEN now() AT TIME ZONE 'UTC' ELSE "acknowledgedAt" END,"approvedAt"=CASE WHEN p_stage='APPROVED' THEN now() AT TIME ZONE 'UTC' ELSE "approvedAt" END,"rejectionReason"=CASE WHEN p_stage='REJECTED' THEN p_notes ELSE "rejectionReason" END,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status=c.status;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Claim stage conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id,attempt) VALUES(tenant,gen_random_uuid()::text,c.id,p_stage,p_reference,p_notes,actor,c.cloud_submission_attempt);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CLAIM_STAGE_ATTESTED','InsuranceClaim',c.id);
 RETURN jsonb_build_object('id',c.id,'status',p_stage,'attested',true,'sentToInsurer',false,'externallyVerified',false,'patientBalanceChanged',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.attest_hmo_claim_stage_attempt(text,int,text,text,text,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.attest_hmo_claim_stage_attempt(text,int,text,text,text,numeric) TO zak_cloud_runtime;
CREATE OR REPLACE FUNCTION cloud_emr.attest_hmo_claim_stage(p_claim text,p_stage text,p_reference text,p_notes text,p_amount numeric) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT cloud_emr.attest_hmo_claim_stage_attempt(p_claim,1,p_stage,p_reference,p_notes,p_amount)
$$;
CREATE FUNCTION cloud_emr.attest_hmo_partial_approval_attempt(p_claim text,p_expected_attempt int,p_amount numeric,p_reference text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); c cloud_emr.insurance_claims%ROWTYPE; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 IF p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Exact partial approval and evidence required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||c."invoiceId",0));
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF p_expected_attempt IS DISTINCT FROM c.cloud_submission_attempt THEN RAISE EXCEPTION 'Stale submission attempt' USING ERRCODE='23505'; END IF;
 IF c.status NOT IN ('SUBMITTED','ACKNOWLEDGED') OR c."amountReceived" IS NOT NULL THEN RAISE EXCEPTION 'Unadjudicated claim required' USING ERRCODE='23505'; END IF;
 IF p_amount>=c."claimAmount" THEN RAISE EXCEPTION 'Use full approval for exact claim amount' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_partial_adjudications(hospital_id,claim_id,approved_amount,disputed_amount,reference,notes,actor_id) VALUES(tenant,c.id,p_amount,c."claimAmount"-p_amount,p_reference,p_notes,actor);
 UPDATE cloud_emr.insurance_claims SET status='APPROVED',"approvedAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status=c.status;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Approval conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id,attempt) VALUES(tenant,gen_random_uuid()::text,c.id,'APPROVED',p_reference,p_notes,actor,c.cloud_submission_attempt);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_PARTIAL_APPROVAL_ATTESTED','InsuranceClaim',c.id);
 RETURN jsonb_build_object('id',c.id,'status','APPROVED','approvedAmount',p_amount::numeric(12,2)::text,'disputedAmount',(c."claimAmount"-p_amount)::numeric(12,2)::text,'financialReviewRequired',true,'patientBalanceChanged',false,'externallyVerified',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.attest_hmo_partial_approval_attempt(text,int,numeric,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.attest_hmo_partial_approval_attempt(text,int,numeric,text,text) TO zak_cloud_runtime;
CREATE OR REPLACE FUNCTION cloud_emr.attest_hmo_partial_approval(p_claim text,p_amount numeric,p_reference text,p_notes text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT cloud_emr.attest_hmo_partial_approval_attempt(p_claim,1,p_amount,p_reference,p_notes)
$$;
CREATE OR REPLACE FUNCTION cloud_emr.record_hmo_installment(p_claim text,p_amount numeric,p_reference text,p_notes text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); c cloud_emr.insurance_claims%ROWTYPE; s cloud_emr.cloud_hmo_claim_snapshot%ROWTYPE; i cloud_emr.invoices%ROWTYPE; r cloud_emr.cloud_hmo_remittances%ROWTYPE; pid text:=gen_random_uuid()::text; approved numeric; received numeric; after_received numeric; copay_paid numeric; insurer_paid numeric; remitted numeric; rem_count int; payment_count int; done boolean; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Exact positive remittance with evidence required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||c."invoiceId",0));
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 SELECT * INTO r FROM cloud_emr.cloud_hmo_remittances WHERE hospital_id=tenant AND request_id=p_request;
 IF FOUND THEN
  IF r.claim_id<>c.id OR r.amount<>p_amount OR r.external_reference<>p_reference OR r.actor_id<>actor THEN RAISE EXCEPTION 'Request reused' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('claimId',c.id,'paymentId',r.payment_id,'status',c.status,'amountReceived',coalesce(c."amountReceived",0)::numeric(12,2)::text,'replayed',true,'bankVerified',false);
 END IF;
 IF c.status<>'APPROVED' THEN RAISE EXCEPTION 'Approved open claim required' USING ERRCODE='23505'; END IF;
 SELECT approved_amount INTO approved FROM cloud_emr.cloud_hmo_partial_adjudications WHERE hospital_id=tenant AND claim_id=c.id;
 approved:=coalesce(approved,c."claimAmount");received:=coalesce(c."amountReceived",0);
 IF approved>c."claimAmount" OR received<0 OR received>=approved THEN RAISE EXCEPTION 'No approved remittance outstanding' USING ERRCODE='23505'; END IF;
 IF p_amount>approved-received THEN RAISE EXCEPTION 'Amount exceeds approved outstanding' USING ERRCODE='22023'; END IF;
 SELECT * INTO s FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND claim_id=c.id;
 IF NOT FOUND OR s.covered<>c."claimAmount" THEN RAISE EXCEPTION 'Claim snapshot mismatch' USING ERRCODE='23505'; END IF;
 SELECT * INTO i FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=c."invoiceId" AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE';
 IF NOT FOUND OR i.status NOT IN ('ISSUED','PARTIAL') OR i."netAmount"<>s.gross OR i."totalAmount"<>s.gross OR i.discount<>0 OR i."paidAmount"<>s.copay+received OR i."balanceDue"<>s.covered-received THEN RAISE EXCEPTION 'Invoice reconciliation conflict' USING ERRCODE='23505'; END IF;
 SELECT coalesce(sum(amount) FILTER(WHERE method IN ('CASH','POS','BANK_TRANSFER')),0),coalesce(sum(amount) FILTER(WHERE method='INSURANCE'),0),count(*) FILTER(WHERE method='INSURANCE') INTO copay_paid,insurer_paid,payment_count FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id;
 SELECT coalesce(sum(x.amount),0),count(*) INTO remitted,rem_count FROM cloud_emr.cloud_hmo_remittances x JOIN cloud_emr.payments p ON p.hospital_id=x.hospital_id AND p.id=x.payment_id AND p."invoiceId"=i.id AND p.amount=x.amount AND p.method='INSURANCE' WHERE x.hospital_id=tenant AND x.claim_id=c.id;
 IF copay_paid<>s.copay OR insurer_paid<>received OR remitted<>received OR rem_count<>payment_count OR rem_count<>(SELECT count(*) FROM cloud_emr.cloud_hmo_remittances WHERE hospital_id=tenant AND claim_id=c.id) OR EXISTS(SELECT 1 FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id AND (method NOT IN ('CASH','POS','BANK_TRANSFER','INSURANCE') OR amount<=0)) OR (SELECT count(*) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id)<>1 OR NOT EXISTS(SELECT 1 FROM cloud_emr.invoice_lines l WHERE l.hospital_id=tenant AND l.id=s.invoice_line_id AND l."invoiceId"=i.id AND l."serviceId"=s.service_id AND l."totalPrice"=s.gross AND l."unitPrice"=s.gross AND l.quantity=1 AND l."approvalStatus"='APPROVED' AND l."hmoAuthorizationId" IS NOT DISTINCT FROM s.authorization_id) THEN RAISE EXCEPTION 'Financial ledger mismatch' USING ERRCODE='23505'; END IF;
 after_received:=received+p_amount;done:=after_received=c."claimAmount";
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference,notes) VALUES(tenant,pid,i.id,actor,p_amount,'INSURANCE','ZC-HMO-RCT-'||pid,'ZC-HMO:'||p_request::text,p_reference);
 UPDATE cloud_emr.invoices SET status=CASE WHEN done THEN 'PAID'::cloud_emr."InvoiceStatus" ELSE 'PARTIAL'::cloud_emr."InvoiceStatus" END,"paidAmount"=s.copay+after_received,"balanceDue"=s.covered-after_received,"paidAt"=CASE WHEN done THEN now() AT TIME ZONE 'UTC' ELSE NULL END,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=i.id AND status=i.status;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Invoice conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.insurance_claims SET status=CASE WHEN done THEN 'PAID'::cloud_emr."InsuranceClaimStatus" ELSE 'APPROVED'::cloud_emr."InsuranceClaimStatus" END,"amountReceived"=after_received,"paidAt"=CASE WHEN done THEN now() AT TIME ZONE 'UTC' ELSE NULL END,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status='APPROVED';
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Claim conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_remittances(hospital_id,claim_id,payment_id,request_id,external_reference,amount,actor_id) VALUES(tenant,c.id,pid,p_request,p_reference,p_amount,actor);
 IF done THEN INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id,attempt) VALUES(tenant,gen_random_uuid()::text,c.id,'PAID',p_reference,p_notes,actor,c.cloud_submission_attempt);END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_INSTALLMENT_RECORDED','InsuranceClaim',c.id);
 RETURN jsonb_build_object('claimId',c.id,'paymentId',pid,'receiptNo','ZC-HMO-RCT-'||pid,'status',CASE WHEN done THEN 'PAID' ELSE 'APPROVED' END,'amountReceived',after_received::numeric(12,2)::text,'approvedOutstanding',(approved-after_received)::numeric(12,2)::text,'disputedAmount',(c."claimAmount"-approved)::numeric(12,2)::text,'financialReviewRequired',approved<c."claimAmount",'patientBalanceChanged',false,'replayed',false,'bankVerified',false);
END $$;
CREATE OR REPLACE FUNCTION cloud_emr.settle_hmo_claim(p_claim text,p_amount numeric,p_reference text,p_notes text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); c cloud_emr.insurance_claims%ROWTYPE; s cloud_emr.cloud_hmo_claim_snapshot%ROWTYPE; i cloud_emr.invoices%ROWTYPE; r cloud_emr.cloud_hmo_remittances%ROWTYPE; pid text:=gen_random_uuid()::text; total numeric; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Exact amount and actual remittance evidence required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||c."invoiceId",0));
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 SELECT * INTO r FROM cloud_emr.cloud_hmo_remittances WHERE hospital_id=tenant AND request_id=p_request;
 IF FOUND THEN
  IF r.claim_id<>c.id OR r.amount<>p_amount OR r.external_reference<>p_reference OR r.actor_id<>actor THEN RAISE EXCEPTION 'Payment request already used' USING ERRCODE='23505'; END IF;
  IF c.status<>'PAID' OR r.amount<>c."claimAmount" THEN RAISE EXCEPTION 'Use installment endpoint to replay installment receipt' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('claimId',c.id,'paymentId',r.payment_id,'status','PAID','replayed',true,'bankVerified',false);
 END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_partial_adjudications WHERE hospital_id=tenant AND claim_id=c.id) THEN RAISE EXCEPTION 'Use installment remittance for partial adjudication' USING ERRCODE='23505'; END IF;
 IF c.status<>'APPROVED' OR c."amountReceived" IS NOT NULL THEN RAISE EXCEPTION 'Approved unpaid claim required' USING ERRCODE='23505'; END IF;
 SELECT * INTO s FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND claim_id=c.id;
 SELECT * INTO i FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=c."invoiceId" AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE';
 IF NOT FOUND OR i.status NOT IN ('ISSUED','PARTIAL') OR i."netAmount"<>s.gross OR i."totalAmount"<>s.gross OR i.discount<>0 OR i."paidAmount"<>s.copay OR i."balanceDue"<>s.covered OR c."claimAmount"<>s.covered THEN RAISE EXCEPTION 'Invoice or claim reconciliation conflict' USING ERRCODE='23505'; END IF;
 IF p_amount<>s.covered THEN RAISE EXCEPTION 'Partial or excess remittance needs separate reconciliation' USING ERRCODE='22023'; END IF;
 SELECT coalesce(sum(amount),0) INTO total FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id;
 IF total<>s.copay OR EXISTS(SELECT 1 FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id AND (method NOT IN ('CASH','POS','BANK_TRANSFER') OR amount<=0)) OR (SELECT count(*) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id)<>1 OR NOT EXISTS(SELECT 1 FROM cloud_emr.invoice_lines l WHERE l.hospital_id=tenant AND l.id=s.invoice_line_id AND l."invoiceId"=i.id AND l."serviceId"=s.service_id AND l."totalPrice"=s.gross AND l."unitPrice"=s.gross AND l.quantity=1 AND l."approvalStatus"='APPROVED' AND l."hmoAuthorizationId" IS NOT DISTINCT FROM s.authorization_id) THEN RAISE EXCEPTION 'Source financial ledger changed' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference,notes) VALUES(tenant,pid,i.id,actor,p_amount,'INSURANCE','ZC-HMO-RCT-'||pid,'ZC-HMO:'||p_request::text,p_reference);
 UPDATE cloud_emr.invoices SET status='PAID',"paidAmount"="netAmount","balanceDue"=0,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=i.id AND status=i.status;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Invoice settlement conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.insurance_claims SET status='PAID',"amountReceived"=p_amount,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status='APPROVED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Claim settlement conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_remittances(hospital_id,claim_id,payment_id,request_id,external_reference,amount,actor_id) VALUES(tenant,c.id,pid,p_request,p_reference,p_amount,actor);
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id,attempt) VALUES(tenant,gen_random_uuid()::text,c.id,'PAID',p_reference,p_notes,actor,c.cloud_submission_attempt);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_REMITTANCE_RECORDED','InsuranceClaim',c.id);
 RETURN jsonb_build_object('claimId',c.id,'paymentId',pid,'receiptNo','ZC-HMO-RCT-'||pid,'status','PAID','replayed',false,'bankVerified',false);
END $$;
CREATE OR REPLACE FUNCTION cloud_emr.read_hmo_claim(p_claim text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); c cloud_emr.insurance_claims%ROWTYPE; s cloud_emr.cloud_hmo_claim_snapshot%ROWTYPE; history jsonb; approved numeric; received numeric; disputed numeric; outstanding numeric;
BEGIN
 IF cloud_core.hmo_staff() IS NULL AND cloud_core.billing_actor('CASH') IS NULL THEN RAISE EXCEPTION 'HMO or financial staff required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO s FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND claim_id=c.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim snapshot missing' USING ERRCODE='23505'; END IF;
 IF cloud_core.hmo_staff() IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id' ORDER BY recorded_at,id),'[]'::jsonb) INTO history FROM cloud_emr.cloud_hmo_claim_events x WHERE hospital_id=tenant AND claim_id=c.id;
 END IF;
 received:=coalesce(c."amountReceived",0);
 IF c.status IN ('APPROVED','PAID') THEN
  SELECT approved_amount INTO approved FROM cloud_emr.cloud_hmo_partial_adjudications WHERE hospital_id=tenant AND claim_id=c.id;
  approved:=coalesce(approved,c."claimAmount");disputed:=c."claimAmount"-approved;outstanding:=approved-received;
 END IF;
 RETURN jsonb_build_object('approvedAmount',approved::numeric(12,2)::text,'disputedAmount',disputed::numeric(12,2)::text,'approvedOutstanding',outstanding::numeric(12,2)::text,'financialReviewRequired',coalesce(disputed>0,false),'submissionAttempt',c.cloud_submission_attempt,'id',c.id,'invoiceId',c."invoiceId",'status',c.status,'claimAmount',c."claimAmount"::text,'amountReceived',coalesce(c."amountReceived",0)::numeric(12,2)::text,'gross',s.gross::text,'copay',s.copay::text,'history',history,'externallyVerified',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.resubmit_hmo_claim(text,int,text,text,text),cloud_emr.read_hmo_claim_revisions(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.resubmit_hmo_claim(text,int,text,text,text),cloud_emr.read_hmo_claim_revisions(text) TO zak_cloud_runtime;
COMMIT;
