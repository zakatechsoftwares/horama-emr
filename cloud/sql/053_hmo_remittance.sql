-- Exact full insurer remittance against approved native claim and matched invoice.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_hmo_remittances(hospital_id uuid NOT NULL,claim_id text NOT NULL,payment_id text NOT NULL,request_id uuid NOT NULL,external_reference text NOT NULL CHECK(length(trim(external_reference)) BETWEEN 1 AND 250),amount numeric(12,2) NOT NULL CHECK(amount>0),actor_id text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(hospital_id,claim_id),UNIQUE(hospital_id,request_id),UNIQUE(hospital_id,external_reference),FOREIGN KEY(hospital_id,claim_id) REFERENCES cloud_emr.insurance_claims(hospital_id,id),FOREIGN KEY(hospital_id,payment_id) REFERENCES cloud_emr.payments(hospital_id,id),FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id));
ALTER TABLE cloud_emr.cloud_hmo_remittances ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_hmo_remittances FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_hmo_remittances FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_remittance_read ON cloud_emr.cloud_hmo_remittances FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY hmo_remittance_insert ON cloud_emr.cloud_hmo_remittances FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.billing_actor('CASH'));
CREATE POLICY hmo_payment_event_insert ON cloud_emr.cloud_hmo_claim_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.billing_actor('CASH') AND stage='PAID');
CREATE POLICY hmo_claim_paid_update ON cloud_emr.insurance_claims FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND status='APPROVED' AND cloud_core.billing_actor('CASH') IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND status='PAID' AND "amountReceived"="claimAmount" AND "paidAt" IS NOT NULL AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY hmo_invoice_paid_update ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status IN ('ISSUED','PARTIAL') AND cloud_core.billing_actor('CASH') IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='PAID' AND "paidAmount"="netAmount" AND "balanceDue"=0 AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE UNIQUE INDEX hmo_payment_reference_once ON cloud_emr.payments(hospital_id,reference) WHERE reference LIKE 'ZC-HMO:%';
CREATE POLICY hmo_payment_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "processedById"=cloud_core.billing_actor('CASH') AND method='INSURANCE' AND reference LIKE 'ZC-HMO:%' AND amount>0 AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id=payments."invoiceId" AND i.notes='CLOUD_HMO_RECONCILED' AND i."paymentType"='INSURANCE' AND i.status IN ('ISSUED','PARTIAL') AND i."balanceDue"=payments.amount));
CREATE POLICY hmo_payment_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.billing_actor('CASH') AND action='HMO_REMITTANCE_RECORDED' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.settle_hmo_claim(p_claim text,p_amount numeric,p_reference text,p_notes text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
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
  RETURN jsonb_build_object('claimId',c.id,'paymentId',r.payment_id,'status','PAID','replayed',true,'bankVerified',false);
 END IF;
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
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id) VALUES(tenant,gen_random_uuid()::text,c.id,'PAID',p_reference,p_notes,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_REMITTANCE_RECORDED','InsuranceClaim',c.id);
 RETURN jsonb_build_object('claimId',c.id,'paymentId',pid,'receiptNo','ZC-HMO-RCT-'||pid,'status','PAID','replayed',false,'bankVerified',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.settle_hmo_claim(text,numeric,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.settle_hmo_claim(text,numeric,text,text,uuid) TO zak_cloud_runtime;
COMMIT;
