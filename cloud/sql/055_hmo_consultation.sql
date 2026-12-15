-- Consultation-only insurance source; clinical completion independent of financial review.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_hmo_consult_services(
 hospital_id uuid NOT NULL,encounter_id text NOT NULL,patient_id text NOT NULL,service_id text NOT NULL,doctor_id text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,encounter_id),UNIQUE(hospital_id,encounter_id,patient_id,service_id),
 FOREIGN KEY(hospital_id,encounter_id,patient_id) REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id),FOREIGN KEY(hospital_id,doctor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE TABLE cloud_emr.cloud_hmo_consult_bills(
 hospital_id uuid NOT NULL,encounter_id text NOT NULL,invoice_id text NOT NULL,patient_id text NOT NULL,service_id text NOT NULL,enrolment_id text NOT NULL,company_id text NOT NULL,plan_id text NOT NULL,tariff_id text NOT NULL,authorization_id text,
 gross numeric(12,2) NOT NULL CHECK(gross>0),covered numeric(12,2) NOT NULL CHECK(covered>0),copay numeric(12,2) NOT NULL CHECK(copay>=0),issued_by text NOT NULL,issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,encounter_id),UNIQUE(hospital_id,invoice_id),
 FOREIGN KEY(hospital_id,encounter_id,patient_id,service_id) REFERENCES cloud_emr.cloud_hmo_consult_services(hospital_id,encounter_id,patient_id,service_id),
 FOREIGN KEY(hospital_id,invoice_id,patient_id) REFERENCES cloud_emr.invoices(hospital_id,id,"patientId"),
 FOREIGN KEY(hospital_id,enrolment_id,patient_id,company_id,plan_id) REFERENCES cloud_emr.cloud_hmo_enrolments(hospital_id,id,patient_id,company_id,plan_id),
 FOREIGN KEY(hospital_id,tariff_id,plan_id,company_id,service_id) REFERENCES cloud_emr.cloud_hmo_tariffs(hospital_id,id,plan_id,company_id,service_id),
 FOREIGN KEY(hospital_id,authorization_id) REFERENCES cloud_emr.hmo_authorizations(hospital_id,id),FOREIGN KEY(hospital_id,issued_by) REFERENCES cloud_emr.users(hospital_id,id),CHECK(gross=covered+copay)
);
CREATE UNIQUE INDEX hmo_consult_auth_once ON cloud_emr.cloud_hmo_consult_bills(hospital_id,authorization_id) WHERE authorization_id IS NOT NULL;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['cloud_hmo_consult_services','cloud_hmo_consult_bills'] LOOP
 EXECUTE format('ALTER TABLE cloud_emr.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE cloud_emr.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON cloud_emr.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control',t);
 END LOOP; END $$;
CREATE POLICY hmo_consult_service_read ON cloud_emr.cloud_hmo_consult_services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (doctor_id=cloud_core.clinical_actor('DOCTOR') OR cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY hmo_consult_service_insert ON cloud_emr.cloud_hmo_consult_services FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND doctor_id=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY hmo_consult_bill_read ON cloud_emr.cloud_hmo_consult_bills FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY hmo_consult_bill_insert ON cloud_emr.cloud_hmo_consult_bills FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND issued_by=cloud_core.hmo_admin());
CREATE POLICY hmo_consult_encounter_close ON cloud_emr.encounters FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='DRAFT' AND type='OUTPATIENT') WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='LOCKED' AND "lockedAt" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_consult_services s WHERE s.hospital_id=encounters.hospital_id AND s.encounter_id=encounters.id AND s.patient_id=encounters."patientId"));
CREATE POLICY hmo_consult_visit_close ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='WITH_DOCTOR') WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='COMPLETED' AND "checkedOutAt" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.cloud_hmo_consult_services s ON s.hospital_id=e.hospital_id AND s.encounter_id=e.id WHERE e.hospital_id=visits.hospital_id AND e."visitId"=visits.id AND e."patientId"=visits."patientId" AND e.status='LOCKED'));
CREATE POLICY hmo_consult_source_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='LOCKED' AND cloud_core.hmo_admin() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_consult_services s WHERE s.hospital_id=encounters.hospital_id AND s.encounter_id=encounters.id));
CREATE POLICY hmo_consult_invoice_insert ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='ISSUED' AND "paidAmount"=0 AND discount=0 AND "totalAmount"="netAmount" AND "balanceDue"="netAmount" AND "netAmount">0 AND "visitId" IS NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_consult_services s WHERE s.hospital_id=invoices.hospital_id AND s.encounter_id=invoices."encounterId" AND s.patient_id=invoices."patientId"));
CREATE POLICY hmo_consult_line_insert ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND quantity=1 AND "serviceId" IS NOT NULL AND "drugItemId" IS NULL AND "approvalStatus"='APPROVED' AND "unitPrice"="totalPrice" AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_HMO_RECONCILED' AND i.status='ISSUED' AND i."totalAmount"=invoice_lines."totalPrice"));
CREATE POLICY hmo_consult_copay_update ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='ISSUED' AND "paidAmount"=0 AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_consult_bills b WHERE b.hospital_id=invoices.hospital_id AND b.invoice_id=invoices.id AND b.copay>0)) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='PARTIAL' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_consult_bills b WHERE b.hospital_id=invoices.hospital_id AND b.invoice_id=invoices.id AND b.copay=invoices."paidAmount" AND b.covered=invoices."balanceDue" AND b.gross=invoices."netAmount"));
CREATE UNIQUE INDEX hmo_copay_request_once ON cloud_emr.payments(hospital_id,reference) WHERE reference LIKE 'ZC-HMO-COPAY:%';
CREATE UNIQUE INDEX hmo_copay_invoice_once ON cloud_emr.payments(hospital_id,"invoiceId") WHERE reference LIKE 'ZC-HMO-COPAY:%';
CREATE POLICY hmo_consult_copay_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "processedById"=cloud_core.billing_actor('CASH') AND method='CASH' AND reference LIKE 'ZC-HMO-COPAY:%' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_consult_bills b WHERE b.hospital_id=payments.hospital_id AND b.invoice_id=payments."invoiceId" AND b.copay=payments.amount AND b.copay>0));
CREATE POLICY hmo_consult_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "entityId" IS NOT NULL AND ((action='HMO_CONSULT_SERVICE_RECORDED' AND "userId"=cloud_core.clinical_actor('DOCTOR')) OR (action='HMO_CONSULT_INVOICE_ISSUED' AND "userId"=cloud_core.hmo_admin()) OR (action='HMO_CONSULT_COPAY_RECORDED' AND "userId"=cloud_core.billing_actor('CASH'))));
CREATE FUNCTION cloud_emr.complete_hmo_consult_service(p_enc text,p_service text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); patient text; enc cloud_emr.encounters%ROWTYPE; n int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_note,''))) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Completion note required' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,doc);
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND type='OUTPATIENT';
 IF NOT FOUND OR coalesce(length(trim(enc."historyOfPresentingComplaint")),0)=0 OR coalesce(length(trim(enc."managementPlan")),0)=0 THEN RAISE EXCEPTION 'Complete outpatient documentation required' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND category='CONSULTATION' AND "isActive") THEN RAISE EXCEPTION 'Active consultation service required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=tenant AND "encounterId"=p_enc) OR EXISTS(SELECT 1 FROM cloud_emr.prescriptions WHERE hospital_id=tenant AND "encounterId"=p_enc) THEN RAISE EXCEPTION 'Orders require separate integrated workflow' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_consult_services(hospital_id,encounter_id,patient_id,service_id,doctor_id) VALUES(tenant,p_enc,patient,p_service,doc);
 UPDATE cloud_emr.encounters SET status='LOCKED',"submittedAt"=now() AT TIME ZONE 'UTC',"lockedAt"=now() AT TIME ZONE 'UTC',cloud_completion_note=p_note,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_enc AND status='DRAFT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Encounter conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.visits SET status='COMPLETED',"checkedOutAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=enc."visitId" AND "doctorId"=doc AND status='WITH_DOCTOR';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'HMO_CONSULT_SERVICE_RECORDED','Encounter',p_enc);
 RETURN jsonb_build_object('encounterId',p_enc,'status','LOCKED','billingReviewRequired',true,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.issue_hmo_consult_invoice(p_enc text,p_enrolment text,p_auth text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); s cloud_emr.cloud_hmo_consult_services%ROWTYPE; enc cloud_emr.encounters%ROWTYPE; e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; a cloud_emr.hmo_authorizations%ROWTYPE; plan_auth boolean; service_day date; label text; iid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit invoice confirmation required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':order-encounter:'||p_enc,0));
 SELECT * INTO s FROM cloud_emr.cloud_hmo_consult_services WHERE hospital_id=tenant AND encounter_id=p_enc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Recorded consultation service not found' USING ERRCODE='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_consult_bills WHERE hospital_id=tenant AND encounter_id=p_enc) THEN RAISE EXCEPTION 'Consultation already invoiced' USING ERRCODE='23505'; END IF;
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND "patientId"=s.patient_id AND status='LOCKED' AND "lockedAt" IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Locked consultation required' USING ERRCODE='23505'; END IF;
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment AND patient_id=s.patient_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching enrolment not found' USING ERRCODE='P0002'; END IF;
 service_day:=(enc."lockedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date;
 IF service_day<>(now() AT TIME ZONE 'Africa/Lagos')::date OR NOT cloud_core.current_hmo_eligibility(e.id) OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=tenant AND v.enrolment_id=e.id AND v.seq=(SELECT max(seq) FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id) AND v.decision='VERIFIED' AND v.recorded_at<=enc."lockedAt" AT TIME ZONE 'UTC' AND v.valid_until>=service_day) THEN RAISE EXCEPTION 'Same-day prior eligibility attestation required' USING ERRCODE='23505'; END IF;
 SELECT * INTO t FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=e.plan_id AND service_id=s.service_id AND service_day BETWEEN effective_from AND effective_until AND covered_amount>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible tariff required' USING ERRCODE='23505'; END IF;
 SELECT authorization_required INTO plan_auth FROM cloud_emr.cloud_hmo_plans WHERE hospital_id=tenant AND id=e.plan_id AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active plan required' USING ERRCODE='23505'; END IF;
 IF plan_auth OR t.authorization_required OR p_auth IS NOT NULL THEN
  SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=p_auth AND cloud_enrolment_id=e.id AND "patientId"=e.patient_id AND "hmoCompanyId"=e.company_id AND cloud_plan_id=e.plan_id AND "serviceId"=s.service_id AND status='APPROVED' AND "authorizedAt"<=enc."lockedAt" AND "expiresAt">=enc."lockedAt" AND "revokedAt" IS NULL AND "verificationCode" IS NOT NULL;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND authorization_id=p_auth) THEN RAISE EXCEPTION 'Unused matching prior authorization required' USING ERRCODE='23505'; END IF;
 END IF;
 SELECT name INTO label FROM cloud_emr.services WHERE hospital_id=tenant AND id=s.service_id AND "isActive" AND category='CONSULTATION';
 IF NOT FOUND THEN RAISE EXCEPTION 'Active consultation service required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","encounterId",status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-HMO-CONS-'||iid,s.patient_id,p_enc,'ISSUED','INSURANCE',t.gross_amount,t.gross_amount,t.gross_amount,'CLOUD_HMO_RECONCILED',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId","hmoAuthorizationId",description,quantity,"unitPrice","totalPrice","approvalStatus") VALUES(tenant,gen_random_uuid()::text,iid,s.service_id,a.id,label,1,t.gross_amount,t.gross_amount,'APPROVED');
 INSERT INTO cloud_emr.cloud_hmo_consult_bills(hospital_id,encounter_id,invoice_id,patient_id,service_id,enrolment_id,company_id,plan_id,tariff_id,authorization_id,gross,covered,copay,issued_by) VALUES(tenant,p_enc,iid,s.patient_id,s.service_id,e.id,e.company_id,e.plan_id,t.id,a.id,t.gross_amount,t.covered_amount,t.copay_amount,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CONSULT_INVOICE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('invoiceId',iid,'gross',t.gross_amount::text,'copay',t.copay_amount::text,'covered',t.covered_amount::text,'status','ISSUED','clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.record_hmo_consult_copay(p_invoice text,p_amount numeric,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); b cloud_emr.cloud_hmo_consult_bills%ROWTYPE; i cloud_emr.invoices%ROWTYPE; p cloud_emr.payments%ROWTYPE; pid text:=gen_random_uuid()::text; ref text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Exact positive cash amount required' USING ERRCODE='22023'; END IF;
 ref:='ZC-HMO-COPAY:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO b FROM cloud_emr.cloud_hmo_consult_bills WHERE hospital_id=tenant AND invoice_id=p_invoice;
 IF NOT FOUND THEN RAISE EXCEPTION 'Consultation insurance invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO p FROM cloud_emr.payments WHERE hospital_id=tenant AND reference=ref;
 IF FOUND THEN
  IF p."invoiceId"<>p_invoice OR p.amount<>p_amount OR p."processedById"<>actor THEN RAISE EXCEPTION 'Payment request reused' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('paymentId',p.id,'receiptNo',p."receiptNo",'replayed',true);
 END IF;
 SELECT * INTO i FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE';
 IF NOT FOUND OR i.status<>'ISSUED' OR i."paidAmount"<>0 OR i."netAmount"<>b.gross OR i."balanceDue"<>b.gross OR EXISTS(SELECT 1 FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=p_invoice) THEN RAISE EXCEPTION 'Invoice not eligible for copay' USING ERRCODE='23505'; END IF;
 IF p_amount<>b.copay THEN RAISE EXCEPTION 'Exact configured copay required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference) VALUES(tenant,pid,p_invoice,actor,p_amount,'CASH','ZC-HMO-COPAY-RCT-'||pid,ref);
 UPDATE cloud_emr.invoices SET status='PARTIAL',"paidAmount"=p_amount,"balanceDue"=b.covered,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_invoice AND status='ISSUED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Copay reconciliation conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CONSULT_COPAY_RECORDED','Payment',pid);
 RETURN jsonb_build_object('paymentId',pid,'receiptNo','ZC-HMO-COPAY-RCT-'||pid,'replayed',false,'remainingInsurerBalance',b.covered::text);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.complete_hmo_consult_service(text,text,text),cloud_emr.issue_hmo_consult_invoice(text,text,text,boolean),cloud_emr.record_hmo_consult_copay(text,numeric,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.complete_hmo_consult_service(text,text,text),cloud_emr.issue_hmo_consult_invoice(text,text,text,boolean),cloud_emr.record_hmo_consult_copay(text,numeric,uuid) TO zak_cloud_runtime;
COMMIT;
