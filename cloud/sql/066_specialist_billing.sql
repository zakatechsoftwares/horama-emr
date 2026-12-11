-- Separate actual-session and actual-implant charges with explicit package review; no automatic charges.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.physio_sessions ADD UNIQUE(hospital_id,id,"patientId");
ALTER TABLE cloud_emr.implant_usage_records ADD UNIQUE(hospital_id,id,"patientId");
CREATE TABLE cloud_core.specialist_service_map(hospital_id uuid NOT NULL,kind text NOT NULL CHECK(kind IN ('PHYSIO','IMPLANT')),item_key text NOT NULL,implant_item_id text,service_id text NOT NULL,PRIMARY KEY(hospital_id,kind,item_key),UNIQUE(hospital_id,service_id),FOREIGN KEY(hospital_id,implant_item_id) REFERENCES cloud_emr.implant_items(hospital_id,id),FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id),CHECK((kind='PHYSIO' AND item_key='SESSION' AND implant_item_id IS NULL) OR (kind='IMPLANT' AND implant_item_id IS NOT NULL AND item_key=implant_item_id)));
ALTER TABLE cloud_core.specialist_service_map ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.specialist_service_map FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.specialist_service_map FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY specialist_map_read ON cloud_core.specialist_service_map FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY specialist_map_insert ON cloud_core.specialist_service_map FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE TABLE cloud_emr.cloud_hmo_specialist_sources(
 hospital_id uuid NOT NULL,id text NOT NULL,kind text NOT NULL CHECK(kind IN ('PHYSIO','IMPLANT')),encounter_id text NOT NULL,patient_id text NOT NULL,service_id text NOT NULL,physio_id text,implant_use_id text,service_time timestamp NOT NULL,
 reviewed_by text NOT NULL,review_reference text NOT NULL CHECK(length(trim(review_reference)) BETWEEN 1 AND 250),review_notes text NOT NULL CHECK(length(trim(review_notes)) BETWEEN 1 AND 4000),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,id,patient_id),UNIQUE(hospital_id,id,encounter_id,patient_id,service_id),UNIQUE(hospital_id,physio_id),UNIQUE(hospital_id,implant_use_id),
 FOREIGN KEY(hospital_id,encounter_id,patient_id) REFERENCES cloud_emr.encounters(hospital_id,id,"patientId"),FOREIGN KEY(hospital_id,physio_id,patient_id) REFERENCES cloud_emr.physio_sessions(hospital_id,id,"patientId"),FOREIGN KEY(hospital_id,implant_use_id,patient_id) REFERENCES cloud_emr.implant_usage_records(hospital_id,id,"patientId"),
 FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id),FOREIGN KEY(hospital_id,reviewed_by) REFERENCES cloud_emr.users(hospital_id,id),
 CHECK((kind='PHYSIO' AND physio_id IS NOT NULL AND implant_use_id IS NULL) OR (kind='IMPLANT' AND implant_use_id IS NOT NULL AND physio_id IS NULL))
);
ALTER TABLE cloud_emr.invoices ADD COLUMN cloud_specialist_source_id text;
ALTER TABLE cloud_emr.invoices ADD FOREIGN KEY(hospital_id,cloud_specialist_source_id,"patientId") REFERENCES cloud_emr.cloud_hmo_specialist_sources(hospital_id,id,patient_id);
ALTER TABLE cloud_emr.invoices ADD CHECK(cloud_specialist_source_id IS NULL OR ("encounterId" IS NULL AND "visitId" IS NULL AND num_nonnulls(cloud_hmo_round_id,cloud_theatre_case_id,cloud_delivery_record_id,cloud_hmo_lab_investigation_id,cloud_hmo_rx_prescription_line_id,cloud_anc_booking_id)=0 AND ((notes='CLOUD_SPECIALIST' AND "paymentType"='OUT_OF_POCKET') OR (notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE'))));
CREATE UNIQUE INDEX specialist_invoice_once ON cloud_emr.invoices(hospital_id,cloud_specialist_source_id) WHERE cloud_specialist_source_id IS NOT NULL;
CREATE TABLE cloud_emr.cloud_hmo_specialist_bills(
 hospital_id uuid NOT NULL,source_id text NOT NULL,encounter_id text NOT NULL,invoice_id text NOT NULL,patient_id text NOT NULL,service_id text NOT NULL,enrolment_id text NOT NULL,company_id text NOT NULL,plan_id text NOT NULL,tariff_id text NOT NULL,authorization_id text,service_time timestamp NOT NULL,
 gross numeric(12,2) NOT NULL CHECK(gross>0),covered numeric(12,2) NOT NULL CHECK(covered>0),copay numeric(12,2) NOT NULL CHECK(copay>=0),issued_by text NOT NULL,issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,source_id),UNIQUE(hospital_id,invoice_id),FOREIGN KEY(hospital_id,source_id,encounter_id,patient_id,service_id) REFERENCES cloud_emr.cloud_hmo_specialist_sources(hospital_id,id,encounter_id,patient_id,service_id),
 FOREIGN KEY(hospital_id,invoice_id,patient_id) REFERENCES cloud_emr.invoices(hospital_id,id,"patientId"),FOREIGN KEY(hospital_id,enrolment_id,patient_id,company_id,plan_id) REFERENCES cloud_emr.cloud_hmo_enrolments(hospital_id,id,patient_id,company_id,plan_id),
 FOREIGN KEY(hospital_id,tariff_id,plan_id,company_id,service_id) REFERENCES cloud_emr.cloud_hmo_tariffs(hospital_id,id,plan_id,company_id,service_id),FOREIGN KEY(hospital_id,authorization_id) REFERENCES cloud_emr.hmo_authorizations(hospital_id,id),FOREIGN KEY(hospital_id,issued_by) REFERENCES cloud_emr.users(hospital_id,id),CHECK(gross=covered+copay)
);
CREATE UNIQUE INDEX specialist_auth_once ON cloud_emr.cloud_hmo_specialist_bills(hospital_id,authorization_id) WHERE authorization_id IS NOT NULL;
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['cloud_hmo_specialist_sources','cloud_hmo_specialist_bills'] LOOP
 EXECUTE format('ALTER TABLE cloud_emr.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE cloud_emr.%I FORCE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON cloud_emr.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control',t);
 END LOOP; END $$;
CREATE POLICY specialist_source_read ON cloud_emr.cloud_hmo_specialist_sources FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY specialist_source_insert ON cloud_emr.cloud_hmo_specialist_sources FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND reviewed_by=cloud_core.hmo_admin());
CREATE POLICY specialist_bill_read ON cloud_emr.cloud_hmo_specialist_bills FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY specialist_bill_insert ON cloud_emr.cloud_hmo_specialist_bills FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND issued_by=cloud_core.hmo_admin());
CREATE POLICY specialist_finance_physio_read ON cloud_emr.physio_sessions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_referral_id IS NOT NULL AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY specialist_finance_case_read ON cloud_emr.theater_cases FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='COMPLETED' AND cloud_core.hmo_admin() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.implant_usage_records u WHERE u.hospital_id=theater_cases.hospital_id AND u."theaterCaseId"=theater_cases.id AND u.cloud_receipt_id IS NOT NULL));
CREATE POLICY specialist_finance_encounter_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='LOCKED' AND cloud_core.hmo_admin() IS NOT NULL AND (EXISTS(SELECT 1 FROM cloud_emr.physio_sessions p WHERE p.hospital_id=encounters.hospital_id AND p."encounterId"=encounters.id AND p."patientId"=encounters."patientId" AND p.cloud_referral_id IS NOT NULL) OR EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_specialist_sources s WHERE s.hospital_id=encounters.hospital_id AND s.encounter_id=encounters.id AND s.patient_id=encounters."patientId") OR EXISTS(SELECT 1 FROM cloud_emr.theater_cases c JOIN cloud_emr.implant_usage_records u ON u.hospital_id=c.hospital_id AND u."theaterCaseId"=c.id WHERE c.hospital_id=encounters.hospital_id AND c."encounterId"=encounters.id AND c."patientId"=encounters."patientId" AND c.status='COMPLETED' AND u.cloud_receipt_id IS NOT NULL)));
CREATE POLICY specialist_invoice_cash_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_SPECIALIST' AND cloud_specialist_source_id IS NOT NULL AND (cloud_core.hmo_admin() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY specialist_invoice_insert ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND cloud_specialist_source_id IS NOT NULL AND (notes='CLOUD_SPECIALIST' AND "paymentType"='OUT_OF_POCKET' OR notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE') AND status='ISSUED' AND "paidAmount"=0 AND discount=0 AND "totalAmount"="netAmount" AND "balanceDue"="netAmount" AND "netAmount">0 AND "encounterId" IS NULL AND "visitId" IS NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_specialist_sources s WHERE s.hospital_id=invoices.hospital_id AND s.id=invoices.cloud_specialist_source_id AND s.patient_id=invoices."patientId"));
CREATE POLICY specialist_cash_line_read ON cloud_emr.invoice_lines FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_SPECIALIST'));
CREATE POLICY specialist_cash_line_insert ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND quantity=1 AND "serviceId" IS NOT NULL AND "drugItemId" IS NULL AND "unitPrice">0 AND "totalPrice"="unitPrice" AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_SPECIALIST' AND i.status='ISSUED'));
CREATE POLICY specialist_cash_payment_read ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-SPECIALIST:%' AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY specialist_cash_payment_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-SPECIALIST:%' AND method='CASH' AND "processedById"=cloud_core.billing_actor('CASH') AND amount>0 AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id=payments."invoiceId" AND i.notes='CLOUD_SPECIALIST' AND i.status='ISSUED' AND i."balanceDue"=payments.amount));
CREATE POLICY specialist_cash_settle ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_SPECIALIST' AND status='ISSUED' AND cloud_core.billing_actor('CASH') IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_SPECIALIST' AND status='PAID' AND "paidAmount"="netAmount" AND "balanceDue"=0 AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE UNIQUE INDEX specialist_cash_request_once ON cloud_emr.payments(hospital_id,reference) WHERE reference LIKE 'ZC-SPECIALIST:%';
CREATE UNIQUE INDEX specialist_cash_invoice_once ON cloud_emr.payments(hospital_id,"invoiceId") WHERE reference LIKE 'ZC-SPECIALIST:%';
CREATE POLICY hmo_specialist_copay_update ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='ISSUED' AND "paidAmount"=0 AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_specialist_bills b WHERE b.hospital_id=invoices.hospital_id AND b.invoice_id=invoices.id AND b.copay>0)) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='PARTIAL' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_specialist_bills b WHERE b.hospital_id=invoices.hospital_id AND b.invoice_id=invoices.id AND b.copay=invoices."paidAmount" AND b.covered=invoices."balanceDue" AND b.gross=invoices."netAmount"));
CREATE POLICY hmo_specialist_copay_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "processedById"=cloud_core.billing_actor('CASH') AND method='CASH' AND reference LIKE 'ZC-HMO-COPAY:%' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_specialist_bills b WHERE b.hospital_id=payments.hospital_id AND b.invoice_id=payments."invoiceId" AND b.copay=payments.amount AND b.copay>0));
CREATE POLICY specialist_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "entityId" IS NOT NULL AND ((action IN ('SPECIALIST_SERVICE_MAPPED','SPECIALIST_SOURCE_REVIEWED','SPECIALIST_INVOICE_ISSUED','HMO_SPECIALIST_INVOICE_ISSUED') AND "userId"=cloud_core.hmo_admin()) OR (action IN ('SPECIALIST_PAYMENT_RECORDED','HMO_SPECIALIST_COPAY_RECORDED') AND "userId"=cloud_core.billing_actor('CASH'))));
CREATE FUNCTION cloud_emr.configure_specialist_service(p_kind text,p_item text,p_service text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND category='OTHER' AND "isActive") OR NOT ((p_kind='PHYSIO' AND p_item='SESSION') OR (p_kind='IMPLANT' AND EXISTS(SELECT 1 FROM cloud_emr.implant_items WHERE hospital_id=tenant AND id=p_item AND cloud_created AND "isActive"))) THEN RAISE EXCEPTION 'Dedicated active specialist service required' USING ERRCODE='22023';END IF;
 INSERT INTO cloud_core.specialist_service_map(hospital_id,kind,item_key,implant_item_id,service_id) VALUES(tenant,p_kind,p_item,CASE WHEN p_kind='IMPLANT' THEN p_item END,p_service);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'SPECIALIST_SERVICE_MAPPED','Service',p_service);
 RETURN jsonb_build_object('serviceId',p_service,'kind',p_kind);
END $$;
CREATE FUNCTION cloud_emr.review_specialist_source(p_kind text,p_source text,p_reference text,p_notes text,p_separate boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); p cloud_emr.physio_sessions%ROWTYPE; u cloud_emr.implant_usage_records%ROWTYPE; c cloud_emr.theater_cases%ROWTYPE; eid text; patient text; item text; svc text; service_at timestamp; sid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF coalesce(p_kind,'') NOT IN ('PHYSIO','IMPLANT') OR p_separate IS DISTINCT FROM true OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Explicit separate charge and package review evidence required' USING ERRCODE='22023';END IF;
 IF p_kind='PHYSIO' THEN
  SELECT * INTO p FROM cloud_emr.physio_sessions WHERE hospital_id=tenant AND id=p_source AND cloud_referral_id IS NOT NULL AND cloud_request_id IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Actual rehabilitation session not found' USING ERRCODE='P0002';END IF;
  eid:=p."encounterId";patient:=p."patientId";service_at:=p."sessionDate";item:='SESSION';
 ELSE
  SELECT * INTO u FROM cloud_emr.implant_usage_records WHERE hospital_id=tenant AND id=p_source AND cloud_receipt_id IS NOT NULL AND cloud_used_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recorded implant use not found' USING ERRCODE='P0002';END IF;
  IF u.cloud_expiry_review THEN RAISE EXCEPTION 'Implant expiry discrepancy needs separate review' USING ERRCODE='23505';END IF;
  SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=u."theaterCaseId" AND "patientId"=u."patientId" AND status='COMPLETED';
  IF NOT FOUND THEN RAISE EXCEPTION 'Completed theatre case required' USING ERRCODE='23505';END IF;
  eid:=c."encounterId";patient:=u."patientId";service_at:=u.cloud_used_at AT TIME ZONE 'UTC';item:=u."implantItemId";
 END IF;
 IF service_at>now() AT TIME ZONE 'UTC' OR NOT EXISTS(SELECT 1 FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=eid AND "patientId"=patient AND status='LOCKED') THEN RAISE EXCEPTION 'Locked service source required' USING ERRCODE='23505';END IF;
 SELECT service_id INTO svc FROM cloud_core.specialist_service_map WHERE hospital_id=tenant AND kind=p_kind AND item_key=item;
 IF NOT FOUND THEN RAISE EXCEPTION 'Explicit catalog mapping required' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_emr.cloud_hmo_specialist_sources(hospital_id,id,kind,encounter_id,patient_id,service_id,physio_id,implant_use_id,service_time,reviewed_by,review_reference,review_notes) VALUES(tenant,sid,p_kind,eid,patient,svc,CASE WHEN p_kind='PHYSIO' THEN p_source END,CASE WHEN p_kind='IMPLANT' THEN p_source END,service_at,actor,p_reference,p_notes);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'SPECIALIST_SOURCE_REVIEWED','CloudSpecialistSource',sid);
 RETURN jsonb_build_object('id',sid,'patientId',patient,'serviceId',svc,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.issue_specialist_cash(p_source text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); s cloud_emr.cloud_hmo_specialist_sources%ROWTYPE; fee numeric; label text; iid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit out-of-pocket charge confirmation required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':specialist-source:'||p_source,0));
 SELECT * INTO s FROM cloud_emr.cloud_hmo_specialist_sources WHERE hospital_id=tenant AND id=p_source;
 IF NOT FOUND THEN RAISE EXCEPTION 'Reviewed specialist source not found' USING ERRCODE='P0002';END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoices WHERE hospital_id=tenant AND cloud_specialist_source_id=s.id) THEN RAISE EXCEPTION 'Source already billed' USING ERRCODE='23505';END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND patient_id=s.patient_id) OR NOT EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id=tenant AND id=s.patient_id AND "paymentType"='OUT_OF_POCKET') THEN RAISE EXCEPTION 'Insurance or alternate payment review required' USING ERRCODE='23505';END IF;
 SELECT price,name INTO fee,label FROM cloud_emr.services WHERE hospital_id=tenant AND id=s.service_id AND category='OTHER' AND "isActive";
 IF NOT FOUND OR fee IS NULL OR fee<=0 OR fee>9999999999.99 OR scale(fee)>2 THEN RAISE EXCEPTION 'Positive catalog fee required' USING ERRCODE='22023';END IF;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",cloud_specialist_source_id,status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-SP-'||iid,s.patient_id,s.id,'ISSUED','OUT_OF_POCKET',fee,fee,fee,'CLOUD_SPECIALIST',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId",description,quantity,"unitPrice","totalPrice","approvalStatus") VALUES(tenant,gen_random_uuid()::text,iid,s.service_id,label,1,fee,fee,'APPROVED');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'SPECIALIST_INVOICE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('invoiceId',iid,'amount',fee::numeric(12,2)::text,'status','ISSUED','clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.issue_hmo_specialist_invoice(p_source text,p_enrolment text,p_auth text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); s cloud_emr.cloud_hmo_specialist_sources%ROWTYPE; e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; a cloud_emr.hmo_authorizations%ROWTYPE; plan_auth boolean; service_day date; label text; iid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit invoice confirmation required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT * INTO s FROM cloud_emr.cloud_hmo_specialist_sources WHERE hospital_id=tenant AND id=p_source;
 IF NOT FOUND THEN RAISE EXCEPTION 'Documented specialist service not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':specialist-source:'||s.id,0));
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_specialist_bills WHERE hospital_id=tenant AND source_id=s.id) OR EXISTS(SELECT 1 FROM cloud_emr.invoices WHERE hospital_id=tenant AND cloud_specialist_source_id=s.id) THEN RAISE EXCEPTION 'Source already billed' USING ERRCODE='23505'; END IF;
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment AND patient_id=s.patient_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching enrolment not found' USING ERRCODE='P0002'; END IF;
 service_day:=(s.service_time AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date;
 IF service_day<>(now() AT TIME ZONE 'Africa/Lagos')::date OR NOT cloud_core.current_hmo_eligibility(e.id) OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=tenant AND v.enrolment_id=e.id AND v.seq=(SELECT max(seq) FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id) AND v.decision='VERIFIED' AND v.recorded_at<=s.service_time AT TIME ZONE 'UTC' AND v.valid_until>=service_day) THEN RAISE EXCEPTION 'Same-day prior eligibility required' USING ERRCODE='23505'; END IF;
 SELECT * INTO t FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=e.plan_id AND service_id=s.service_id AND service_day BETWEEN effective_from AND effective_until AND covered_amount>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible tariff required' USING ERRCODE='23505'; END IF;
 SELECT authorization_required INTO plan_auth FROM cloud_emr.cloud_hmo_plans WHERE hospital_id=tenant AND id=e.plan_id AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active plan required' USING ERRCODE='23505'; END IF;
 IF plan_auth OR t.authorization_required OR p_auth IS NOT NULL THEN
  SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=p_auth AND cloud_enrolment_id=e.id AND "patientId"=e.patient_id AND "hmoCompanyId"=e.company_id AND cloud_plan_id=e.plan_id AND "serviceId"=s.service_id AND status='APPROVED' AND "authorizedAt"<=s.service_time AND "expiresAt">=s.service_time AND "revokedAt" IS NULL AND "verificationCode" IS NOT NULL;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND authorization_id=p_auth) THEN RAISE EXCEPTION 'Unused matching prior authorization required' USING ERRCODE='23505'; END IF;
 END IF;
 SELECT name INTO label FROM cloud_emr.services WHERE hospital_id=tenant AND id=s.service_id AND "isActive" AND category='OTHER';
 IF NOT FOUND THEN RAISE EXCEPTION 'Active exact service required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",cloud_specialist_source_id,status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-HMO-SP-'||iid,s.patient_id,s.id,'ISSUED','INSURANCE',t.gross_amount,t.gross_amount,t.gross_amount,'CLOUD_HMO_RECONCILED',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId","hmoAuthorizationId",description,quantity,"unitPrice","totalPrice","approvalStatus") VALUES(tenant,gen_random_uuid()::text,iid,s.service_id,a.id,label,1,t.gross_amount,t.gross_amount,'APPROVED');
 INSERT INTO cloud_emr.cloud_hmo_specialist_bills(hospital_id,source_id,encounter_id,invoice_id,patient_id,service_id,enrolment_id,company_id,plan_id,tariff_id,authorization_id,service_time,gross,covered,copay,issued_by) VALUES(tenant,s.id,s.encounter_id,iid,s.patient_id,s.service_id,e.id,e.company_id,e.plan_id,t.id,a.id,s.service_time,t.gross_amount,t.covered_amount,t.copay_amount,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_SPECIALIST_INVOICE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('invoiceId',iid,'gross',t.gross_amount::text,'copay',t.copay_amount::text,'covered',t.covered_amount::text,'status','ISSUED','clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.settle_specialist_cash(p_invoice text,p_amount numeric,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); inv cloud_emr.invoices%ROWTYPE; pay cloud_emr.payments%ROWTYPE; pid text:=gen_random_uuid()::text; ref text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Invalid cash settlement' USING ERRCODE='22023'; END IF;
 ref:='ZC-SPECIALIST:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_SPECIALIST' AND cloud_specialist_source_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Specialist invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO pay FROM cloud_emr.payments WHERE hospital_id=tenant AND reference=ref;
 IF FOUND THEN
  IF pay."invoiceId"<>p_invoice OR pay.amount<>p_amount OR pay."processedById"<>actor THEN RAISE EXCEPTION 'Request already used' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('invoiceId',p_invoice,'paymentId',pay.id,'receiptNo',pay."receiptNo",'status','PAID','replayed',true);
 END IF;
 IF inv.status<>'ISSUED' OR inv."paidAmount"<>0 OR inv.discount<>0 OR inv."balanceDue"<>inv."netAmount" OR inv."netAmount"<>inv."totalAmount" THEN RAISE EXCEPTION 'Invoice settlement conflict' USING ERRCODE='23505'; END IF;
 IF p_amount<>inv."balanceDue" OR (SELECT count(*) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice)<>1 OR (SELECT sum("totalPrice") FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice) IS DISTINCT FROM p_amount THEN RAISE EXCEPTION 'Exact reconciled balance required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference) VALUES(tenant,pid,p_invoice,actor,p_amount,'CASH','ZC-SP-RCT-'||pid,ref);
 UPDATE cloud_emr.invoices SET status='PAID',"paidAmount"=p_amount,"balanceDue"=0,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_invoice AND status='ISSUED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Settlement conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'SPECIALIST_PAYMENT_RECORDED','Payment',pid);
 RETURN jsonb_build_object('invoiceId',p_invoice,'paymentId',pid,'receiptNo','ZC-SP-RCT-'||pid,'status','PAID','replayed',false);
END $$;
CREATE FUNCTION cloud_emr.record_hmo_specialist_copay(p_invoice text,p_amount numeric,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); b cloud_emr.cloud_hmo_specialist_bills%ROWTYPE; i cloud_emr.invoices%ROWTYPE; p cloud_emr.payments%ROWTYPE; pid text:=gen_random_uuid()::text; ref text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Exact positive cash amount required' USING ERRCODE='22023'; END IF;
 ref:='ZC-HMO-COPAY:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO b FROM cloud_emr.cloud_hmo_specialist_bills WHERE hospital_id=tenant AND invoice_id=p_invoice;
 IF NOT FOUND THEN RAISE EXCEPTION 'Specialist insurance invoice not found' USING ERRCODE='P0002'; END IF;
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
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_SPECIALIST_COPAY_RECORDED','Payment',pid);
 RETURN jsonb_build_object('paymentId',pid,'receiptNo','ZC-HMO-COPAY-RCT-'||pid,'replayed',false,'remainingInsurerBalance',b.covered::text);
END $$;
CREATE OR REPLACE FUNCTION cloud_emr.draft_hmo_claim(p_invoice text,p_enrolment text,p_reference text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); i cloud_emr.invoices%ROWTYPE; l cloud_emr.invoice_lines%ROWTYPE; e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; a cloud_emr.hmo_authorizations%ROWTYPE; enc cloud_emr.encounters%ROWTYPE; company_name text; plan_auth boolean; cid text:=gen_random_uuid()::text; service_day date; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date; total_paid numeric; n int; source_enc text; service_time timestamp; lab_bill cloud_emr.cloud_hmo_lab_bills%ROWTYPE; rx_bill cloud_emr.cloud_hmo_rx_bills%ROWTYPE; rx_drug text; ip_bill cloud_emr.cloud_hmo_ip_bills%ROWTYPE; sp_bill cloud_emr.cloud_hmo_specialist_bills%ROWTYPE;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Explicit reconciliation reference and notes required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO i FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND "visitId" IS NULL AND ("encounterId" IS NOT NULL OR cloud_hmo_lab_investigation_id IS NOT NULL OR cloud_hmo_rx_prescription_line_id IS NOT NULL OR cloud_theatre_case_id IS NOT NULL OR cloud_delivery_record_id IS NOT NULL OR cloud_hmo_round_id IS NOT NULL OR cloud_specialist_source_id IS NOT NULL);
 IF NOT FOUND THEN RAISE EXCEPTION 'Reconciled insurance source invoice not found' USING ERRCODE='P0002'; END IF;
 IF i.status NOT IN ('ISSUED','PARTIAL') OR i.discount<>0 OR i."netAmount"<>i."totalAmount" OR i."balanceDue"<>i."netAmount"-i."paidAmount" OR i."balanceDue"<=0 THEN RAISE EXCEPTION 'Source invoice inconsistent' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND "invoiceId"=i.id) THEN RAISE EXCEPTION 'Invoice already claimed' USING ERRCODE='23505'; END IF;
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment AND patient_id=i."patientId";
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching enrolment not found' USING ERRCODE='P0002'; END IF;
 IF NOT cloud_core.current_hmo_eligibility(e.id) THEN RAISE EXCEPTION 'Current attested eligibility required' USING ERRCODE='23505'; END IF;
 source_enc:=i."encounterId";
 IF i.cloud_hmo_lab_investigation_id IS NOT NULL THEN
  SELECT * INTO lab_bill FROM cloud_emr.cloud_hmo_lab_bills WHERE hospital_id=tenant AND invoice_id=i.id AND investigation_id=i.cloud_hmo_lab_investigation_id AND enrolment_id=e.id AND patient_id=e.patient_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Matching laboratory bill required' USING ERRCODE='23505'; END IF;
  source_enc:=lab_bill.encounter_id;
 END IF;
 IF i.cloud_hmo_rx_prescription_line_id IS NOT NULL THEN
  SELECT * INTO rx_bill FROM cloud_emr.cloud_hmo_rx_bills WHERE hospital_id=tenant AND invoice_id=i.id AND prescription_line_id=i.cloud_hmo_rx_prescription_line_id AND enrolment_id=e.id AND patient_id=e.patient_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Matching pharmacy bill required' USING ERRCODE='23505'; END IF;
  source_enc:=rx_bill.encounter_id;
  SELECT drug_id INTO rx_drug FROM cloud_emr.cloud_hmo_rx_releases WHERE hospital_id=tenant AND prescription_line_id=rx_bill.prescription_line_id;
 END IF;
 IF num_nonnulls(i.cloud_theatre_case_id,i.cloud_delivery_record_id,i.cloud_hmo_round_id)>0 THEN
  SELECT * INTO ip_bill FROM cloud_emr.cloud_hmo_ip_bills WHERE hospital_id=tenant AND invoice_id=i.id AND enrolment_id=e.id AND patient_id=e.patient_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Matching inpatient service snapshot required' USING ERRCODE='23505'; END IF;
  source_enc:=ip_bill.encounter_id;
 END IF;
 IF i.cloud_specialist_source_id IS NOT NULL THEN
  SELECT * INTO sp_bill FROM cloud_emr.cloud_hmo_specialist_bills WHERE hospital_id=tenant AND invoice_id=i.id AND source_id=i.cloud_specialist_source_id AND enrolment_id=e.id AND patient_id=e.patient_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Matching specialist bill required' USING ERRCODE='23505'; END IF;
  source_enc:=sp_bill.encounter_id;
 END IF;
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=source_enc AND "patientId"=e.patient_id AND status='LOCKED' AND "lockedAt" IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Locked service encounter required' USING ERRCODE='23505'; END IF;
 service_time:=coalesce(sp_bill.service_time,ip_bill.service_time,rx_bill.service_time,lab_bill.service_time,enc."lockedAt");
 service_day:=(service_time AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date;
 IF service_day<>today OR service_time>now() AT TIME ZONE 'UTC' OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=tenant AND v.enrolment_id=e.id AND v.seq=(SELECT max(seq) FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id) AND v.decision='VERIFIED' AND v.recorded_at<=service_time AT TIME ZONE 'UTC' AND v.valid_until>=service_day) THEN RAISE EXCEPTION 'Same-day service with prior attestation required' USING ERRCODE='23505'; END IF;
 SELECT count(*) INTO n FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id;
 IF n<>1 THEN RAISE EXCEPTION 'One reconciled service line required' USING ERRCODE='23505'; END IF;
 SELECT * INTO l FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id AND "serviceId" IS NOT NULL AND "drugItemId" IS NOT DISTINCT FROM rx_drug AND quantity=1 AND "approvalStatus"='APPROVED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Approved catalog service line required' USING ERRCODE='23505'; END IF;
 IF i.cloud_hmo_lab_investigation_id IS NOT NULL AND (l.cloud_investigation_id IS DISTINCT FROM lab_bill.investigation_id OR l."serviceId" IS DISTINCT FROM lab_bill.service_id OR l."hmoAuthorizationId" IS DISTINCT FROM lab_bill.authorization_id) THEN RAISE EXCEPTION 'Laboratory line linkage mismatch' USING ERRCODE='23505'; END IF;
 IF i.cloud_hmo_rx_prescription_line_id IS NOT NULL AND (rx_drug IS NULL OR l.cloud_prescription_line_id IS DISTINCT FROM rx_bill.prescription_line_id OR l."serviceId" IS DISTINCT FROM rx_bill.service_id OR l."hmoAuthorizationId" IS DISTINCT FROM rx_bill.authorization_id) THEN RAISE EXCEPTION 'Pharmacy line linkage mismatch' USING ERRCODE='23505'; END IF;
 IF ip_bill.invoice_id IS NOT NULL AND (l."serviceId" IS DISTINCT FROM ip_bill.service_id OR l."hmoAuthorizationId" IS DISTINCT FROM ip_bill.authorization_id OR l.cloud_prescription_line_id IS NOT NULL OR l.cloud_investigation_id IS NOT NULL) THEN RAISE EXCEPTION 'Inpatient invoice line mismatch' USING ERRCODE='23505'; END IF;
 IF sp_bill.invoice_id IS NOT NULL AND (l."serviceId" IS DISTINCT FROM sp_bill.service_id OR l."hmoAuthorizationId" IS DISTINCT FROM sp_bill.authorization_id OR l.cloud_prescription_line_id IS NOT NULL OR l.cloud_investigation_id IS NOT NULL) THEN RAISE EXCEPTION 'Specialist line mismatch' USING ERRCODE='23505'; END IF;
 SELECT * INTO t FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=e.plan_id AND service_id=l."serviceId" AND service_day BETWEEN effective_from AND effective_until;
 IF NOT FOUND OR t.covered_amount<=0 OR l."totalPrice"<>t.gross_amount OR l."unitPrice"<>t.gross_amount OR i."totalAmount"<>t.gross_amount OR i."paidAmount"<>t.copay_amount OR i."balanceDue"<>t.covered_amount THEN RAISE EXCEPTION 'Invoice and tariff/copay mismatch' USING ERRCODE='23505'; END IF;
 SELECT coalesce(sum(amount),0) INTO total_paid FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id AND method IN ('CASH','POS','BANK_TRANSFER');
 IF total_paid<>t.copay_amount OR EXISTS(SELECT 1 FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id AND (method NOT IN ('CASH','POS','BANK_TRANSFER') OR amount<=0)) THEN RAISE EXCEPTION 'Actual copay ledger mismatch' USING ERRCODE='23505'; END IF;
 SELECT p.authorization_required,c.name INTO plan_auth,company_name FROM cloud_emr.cloud_hmo_plans p JOIN cloud_emr.hmo_companies c ON c.hospital_id=p.hospital_id AND c.id=p.company_id WHERE p.hospital_id=tenant AND p.id=e.plan_id AND p.active AND c."isActive";
 IF NOT FOUND THEN RAISE EXCEPTION 'Active plan and company required' USING ERRCODE='23505'; END IF;
 IF plan_auth OR t.authorization_required OR l."hmoAuthorizationId" IS NOT NULL THEN
  SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=l."hmoAuthorizationId" AND cloud_enrolment_id=e.id AND "patientId"=e.patient_id AND "hmoCompanyId"=e.company_id AND cloud_plan_id=e.plan_id AND "serviceId"=l."serviceId" AND status='APPROVED' AND "authorizedAt"<=service_time AND "expiresAt">=service_time AND "revokedAt" IS NULL AND "verificationCode" IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Matching prior authorization required' USING ERRCODE='23505'; END IF;
 END IF;
 INSERT INTO cloud_emr.insurance_claims(hospital_id,id,"invoiceId","insurerName","hmoCompanyId","monthlyClaimPeriod","authCode","claimAmount",status,notes,"updatedAt") VALUES(tenant,cid,i.id,company_name,e.company_id,to_char(service_day,'YYYY-MM'),a."verificationCode",t.covered_amount,'DRAFT','CLOUD_HMO_CLAIM',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.insurance_claim_lines(hospital_id,id,"claimId","invoiceLineId") VALUES(tenant,gen_random_uuid()::text,cid,l.id);
 INSERT INTO cloud_emr.cloud_hmo_claim_snapshot(hospital_id,claim_id,invoice_id,invoice_line_id,patient_id,company_id,plan_id,enrolment_id,tariff_id,service_id,authorization_id,service_date,gross,covered,copay,source_reference,created_by) VALUES(tenant,cid,i.id,l.id,e.patient_id,e.company_id,e.plan_id,e.id,t.id,l."serviceId",a.id,service_day,t.gross_amount,t.covered_amount,t.copay_amount,p_reference,actor);
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id) VALUES(tenant,gen_random_uuid()::text,cid,'DRAFT',p_reference,p_notes,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CLAIM_CREATED','InsuranceClaim',cid);
 RETURN jsonb_build_object('id',cid,'invoiceId',i.id,'amount',t.covered_amount::text,'status','DRAFT','sentToInsurer',false,'clinicalGate',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.configure_specialist_service(text,text,text),cloud_emr.review_specialist_source(text,text,text,text,boolean),cloud_emr.issue_specialist_cash(text,boolean),cloud_emr.settle_specialist_cash(text,numeric,uuid),cloud_emr.issue_hmo_specialist_invoice(text,text,text,boolean),cloud_emr.record_hmo_specialist_copay(text,numeric,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.configure_specialist_service(text,text,text),cloud_emr.review_specialist_source(text,text,text,text,boolean),cloud_emr.issue_specialist_cash(text,boolean),cloud_emr.settle_specialist_cash(text,numeric,uuid),cloud_emr.issue_hmo_specialist_invoice(text,text,text,boolean),cloud_emr.record_hmo_specialist_copay(text,numeric,uuid) TO zak_cloud_runtime;
COMMIT;
