-- One-unit insured medication candidate, explicit contractual drug-to-service mapping.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.hmo_drug_services(hospital_id uuid NOT NULL,drug_id text NOT NULL,service_id text NOT NULL,PRIMARY KEY(hospital_id,drug_id),UNIQUE(hospital_id,service_id),UNIQUE(hospital_id,drug_id,service_id),FOREIGN KEY(hospital_id,drug_id) REFERENCES cloud_emr.drug_items(hospital_id,id),FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id));
ALTER TABLE cloud_core.hmo_drug_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.hmo_drug_services FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.hmo_drug_services FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_drug_mapping_read ON cloud_core.hmo_drug_services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR cloud_core.hmo_admin() IS NOT NULL));
CREATE POLICY hmo_drug_mapping_insert ON cloud_core.hmo_drug_services FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_drug_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND category='OTHER' AND "isActive" AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY hmo_drug_item_read ON cloud_emr.drug_items FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_drug_mapping_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.hmo_admin() AND action='HMO_DRUG_MAPPING_CREATED' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.configure_hmo_drug_service(p_drug text,p_service text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin();
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.drug_items WHERE hospital_id=tenant AND id=p_drug AND "isActive" AND NOT "requiresLoadingDose") OR NOT EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND "isActive" AND category='OTHER') THEN RAISE EXCEPTION 'Active drug and dedicated contractual service required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_core.hmo_drug_services(hospital_id,drug_id,service_id) VALUES(tenant,p_drug,p_service);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_DRUG_MAPPING_CREATED','DrugItem',p_drug);
 RETURN jsonb_build_object('drugId',p_drug,'serviceId',p_service);
END $$;
ALTER TABLE cloud_emr.prescriptions ADD UNIQUE(hospital_id,id,"encounterId","patientId");
ALTER TABLE cloud_emr.prescription_lines ADD UNIQUE(hospital_id,id,"prescriptionId","drugItemId");
CREATE TABLE cloud_emr.cloud_hmo_rx_releases(
 hospital_id uuid NOT NULL,prescription_line_id text NOT NULL,encounter_id text NOT NULL,patient_id text NOT NULL,service_id text NOT NULL,rx_id text NOT NULL,drug_id text NOT NULL,consultation_service_id text NOT NULL,doctor_id text NOT NULL,release_note text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,prescription_line_id),UNIQUE(hospital_id,encounter_id),UNIQUE(hospital_id,prescription_line_id,encounter_id,patient_id,service_id),
 FOREIGN KEY(hospital_id,prescription_line_id,rx_id,drug_id) REFERENCES cloud_emr.prescription_lines(hospital_id,id,"prescriptionId","drugItemId") ON DELETE RESTRICT, FOREIGN KEY(hospital_id,rx_id,encounter_id,patient_id) REFERENCES cloud_emr.prescriptions(hospital_id,id,"encounterId","patientId") ON DELETE RESTRICT, FOREIGN KEY(hospital_id,drug_id,service_id) REFERENCES cloud_core.hmo_drug_services(hospital_id,drug_id,service_id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,consultation_service_id) REFERENCES cloud_emr.services(hospital_id,id),FOREIGN KEY(hospital_id,doctor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_emr.invoices ADD COLUMN cloud_hmo_rx_prescription_line_id text;
ALTER TABLE cloud_emr.invoices ADD FOREIGN KEY(hospital_id,cloud_hmo_rx_prescription_line_id) REFERENCES cloud_emr.cloud_hmo_rx_releases(hospital_id,prescription_line_id) ON DELETE RESTRICT;
ALTER TABLE cloud_emr.invoices ADD CHECK(cloud_hmo_rx_prescription_line_id IS NULL OR ("encounterId" IS NULL AND "visitId" IS NULL AND "paymentType"='INSURANCE' AND notes='CLOUD_HMO_RECONCILED'));
CREATE UNIQUE INDEX hmo_rx_invoice_once ON cloud_emr.invoices(hospital_id,cloud_hmo_rx_prescription_line_id) WHERE cloud_hmo_rx_prescription_line_id IS NOT NULL;
CREATE TABLE cloud_emr.cloud_hmo_rx_bills(
 hospital_id uuid NOT NULL,prescription_line_id text NOT NULL,encounter_id text NOT NULL,invoice_id text NOT NULL,patient_id text NOT NULL,service_id text NOT NULL,enrolment_id text NOT NULL,company_id text NOT NULL,plan_id text NOT NULL,tariff_id text NOT NULL,authorization_id text,service_time timestamp NOT NULL,
 gross numeric(12,2) NOT NULL CHECK(gross>0),covered numeric(12,2) NOT NULL CHECK(covered>0),copay numeric(12,2) NOT NULL CHECK(copay>=0),issued_by text NOT NULL,issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,prescription_line_id),UNIQUE(hospital_id,invoice_id),
 FOREIGN KEY(hospital_id,prescription_line_id,encounter_id,patient_id,service_id) REFERENCES cloud_emr.cloud_hmo_rx_releases(hospital_id,prescription_line_id,encounter_id,patient_id,service_id),
 FOREIGN KEY(hospital_id,invoice_id,patient_id) REFERENCES cloud_emr.invoices(hospital_id,id,"patientId"),
 FOREIGN KEY(hospital_id,enrolment_id,patient_id,company_id,plan_id) REFERENCES cloud_emr.cloud_hmo_enrolments(hospital_id,id,patient_id,company_id,plan_id),
 FOREIGN KEY(hospital_id,tariff_id,plan_id,company_id,service_id) REFERENCES cloud_emr.cloud_hmo_tariffs(hospital_id,id,plan_id,company_id,service_id),
 FOREIGN KEY(hospital_id,authorization_id) REFERENCES cloud_emr.hmo_authorizations(hospital_id,id),FOREIGN KEY(hospital_id,issued_by) REFERENCES cloud_emr.users(hospital_id,id),CHECK(gross=covered+copay)
);
CREATE UNIQUE INDEX hmo_rx_auth_once ON cloud_emr.cloud_hmo_rx_bills(hospital_id,authorization_id) WHERE authorization_id IS NOT NULL;
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['cloud_hmo_rx_releases','cloud_hmo_rx_bills'] LOOP
 EXECUTE format('ALTER TABLE cloud_emr.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE cloud_emr.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON cloud_emr.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control',t);
 END LOOP; END $$;
CREATE POLICY hmo_rx_release_read ON cloud_emr.cloud_hmo_rx_releases FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (doctor_id=cloud_core.clinical_actor('DOCTOR') OR cloud_core.pharmacy_actor() IS NOT NULL OR cloud_core.hmo_admin() IS NOT NULL));
CREATE POLICY hmo_rx_release_insert ON cloud_emr.cloud_hmo_rx_releases FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND doctor_id=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY hmo_rx_bill_read ON cloud_emr.cloud_hmo_rx_bills FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY hmo_rx_bill_insert ON cloud_emr.cloud_hmo_rx_bills FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND issued_by=cloud_core.hmo_admin());
CREATE POLICY hmo_rx_route_visit ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='WITH_DOCTOR') WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='WAITING_PHARMACY' AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.cloud_hmo_rx_releases r ON r.hospital_id=e.hospital_id AND r.encounter_id=e.id WHERE e.hospital_id=visits.hospital_id AND e."visitId"=visits.id AND e."patientId"=visits."patientId" AND e.status='SUBMITTED'));
CREATE POLICY hmo_rx_finance_header ON cloud_emr.prescriptions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND status='DISPENSED' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_releases r WHERE r.hospital_id=prescriptions.hospital_id AND r.rx_id=prescriptions.id));
CREATE POLICY hmo_rx_finance_dispense ON cloud_emr.dispenses FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_releases r WHERE r.hospital_id=dispenses.hospital_id AND r.prescription_line_id=dispenses."prescriptionLineId"));
CREATE POLICY hmo_rx_invoice_insert ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='ISSUED' AND "paidAmount"=0 AND discount=0 AND "totalAmount"="netAmount" AND "balanceDue"="netAmount" AND "netAmount">0 AND "visitId" IS NULL AND "encounterId" IS NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_releases r WHERE r.hospital_id=invoices.hospital_id AND r.prescription_line_id=invoices.cloud_hmo_rx_prescription_line_id AND r.patient_id=invoices."patientId"));
CREATE POLICY hmo_rx_copay_update ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='ISSUED' AND "paidAmount"=0 AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_bills b WHERE b.hospital_id=invoices.hospital_id AND b.invoice_id=invoices.id AND b.copay>0)) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND status='PARTIAL' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_bills b WHERE b.hospital_id=invoices.hospital_id AND b.invoice_id=invoices.id AND b.copay=invoices."paidAmount" AND b.covered=invoices."balanceDue" AND b.gross=invoices."netAmount"));
CREATE POLICY hmo_rx_copay_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "processedById"=cloud_core.billing_actor('CASH') AND method='CASH' AND reference LIKE 'ZC-HMO-COPAY:%' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_bills b WHERE b.hospital_id=payments.hospital_id AND b.invoice_id=payments."invoiceId" AND b.copay=payments.amount AND b.copay>0));
CREATE POLICY hmo_rx_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "entityId" IS NOT NULL AND ((action IN ('HMO_RX_RELEASED','HMO_RX_REVIEWED') AND "userId"=cloud_core.clinical_actor('DOCTOR')) OR (action='HMO_RX_INVOICE_ISSUED' AND "userId"=cloud_core.hmo_admin()) OR (action='HMO_RX_COPAY_RECORDED' AND "userId"=cloud_core.billing_actor('CASH'))));

CREATE POLICY hmo_rx_line_insert ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND quantity=1 AND "serviceId" IS NOT NULL AND "drugItemId" IS NOT NULL AND cloud_prescription_line_id IS NOT NULL AND "approvalStatus"='APPROVED' AND "unitPrice"="totalPrice" AND EXISTS(SELECT 1 FROM cloud_emr.invoices i JOIN cloud_emr.cloud_hmo_rx_releases r ON r.hospital_id=i.hospital_id AND r.prescription_line_id=i.cloud_hmo_rx_prescription_line_id WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_HMO_RECONCILED' AND i.status='ISSUED' AND i."totalAmount"=invoice_lines."totalPrice" AND r.prescription_line_id=invoice_lines.cloud_prescription_line_id AND r.drug_id=invoice_lines."drugItemId" AND r.service_id=invoice_lines."serviceId"));
CREATE OR REPLACE FUNCTION cloud_emr.pharmacy_eligible(p_enc text,p_patient text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_releases r WHERE r.hospital_id=cloud_core.context_hospital() AND r.encounter_id=p_enc AND r.patient_id=p_patient) OR EXISTS(SELECT 1 FROM cloud_emr.invoices i JOIN cloud_emr.encounters e ON e.hospital_id=i.hospital_id AND e.id=i."encounterId" AND e."patientId"=i."patientId"
 JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" AND v."patientId"=e."patientId"
 WHERE i.hospital_id=cloud_core.context_hospital() AND i.notes='CLOUD_CONSULTATION' AND i.status='PAID' AND i."balanceDue"=0 AND i."paidAmount"=i."netAmount" AND i."isClearedToQueue"
 AND e.id=p_enc AND e."patientId"=p_patient AND e.status='SUBMITTED' AND v.status='WAITING_PHARMACY')
$$;
CREATE OR REPLACE FUNCTION cloud_emr.pharmacy_line_paid(p_line text,p_rx text,p_drug text,p_qty int)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_releases r WHERE r.hospital_id=cloud_core.context_hospital() AND r.prescription_line_id=p_line AND r.rx_id=p_rx AND r.drug_id=p_drug AND p_qty=1) OR EXISTS(SELECT 1 FROM cloud_emr.prescriptions p JOIN cloud_emr.invoices i ON i.hospital_id=p.hospital_id AND i."encounterId"=p."encounterId" AND i."patientId"=p."patientId"
 JOIN cloud_emr.invoice_lines l ON l.hospital_id=i.hospital_id AND l."invoiceId"=i.id
 WHERE p.hospital_id=cloud_core.context_hospital() AND p.id=p_rx AND cloud_emr.pharmacy_eligible(p."encounterId",p."patientId") AND i.notes='CLOUD_CONSULTATION' AND i.status='PAID' AND i."balanceDue"=0 AND i."isClearedToQueue"
 AND l.cloud_prescription_line_id=p_line AND l."drugItemId"=p_drug AND l.quantity=p_qty AND l."approvalStatus"='APPROVED')
$$;
CREATE FUNCTION cloud_emr.release_hmo_rx(p_enc text,p_rx text,p_consult text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); patient text; enc cloud_emr.encounters%ROWTYPE; l cloud_emr.prescription_lines%ROWTYPE; svc text; n int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_note,''))) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Explicit release note required' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,doc);
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND type='OUTPATIENT';
 IF NOT FOUND OR coalesce(length(trim(enc."historyOfPresentingComplaint")),0)=0 OR coalesce(length(trim(enc."managementPlan")),0)=0 THEN RAISE EXCEPTION 'Complete consultation documentation required' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_consult AND category='CONSULTATION' AND "isActive") THEN RAISE EXCEPTION 'Active consultation service required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=tenant AND "encounterId"=p_enc) OR (SELECT count(*) FROM cloud_emr.prescriptions WHERE hospital_id=tenant AND "encounterId"=p_enc)<>1 OR NOT EXISTS(SELECT 1 FROM cloud_emr.prescriptions WHERE hospital_id=tenant AND id=p_rx AND "encounterId"=p_enc AND "patientId"=patient AND "doctorId"=doc AND status='PENDING' AND cloud_request_id IS NOT NULL) OR (SELECT count(*) FROM cloud_emr.prescription_lines WHERE hospital_id=tenant AND "prescriptionId"=p_rx)<>1 THEN RAISE EXCEPTION 'Single prescription line and no labs required' USING ERRCODE='23505'; END IF;
 SELECT * INTO l FROM cloud_emr.prescription_lines WHERE hospital_id=tenant AND "prescriptionId"=p_rx AND status='PENDING' AND quantity=1 AND "dispensedQty"=0;
 IF NOT FOUND THEN RAISE EXCEPTION 'One pending medication unit required' USING ERRCODE='23505'; END IF;
 SELECT service_id INTO svc FROM cloud_core.hmo_drug_services WHERE hospital_id=tenant AND drug_id=l."drugItemId";
 IF NOT FOUND THEN RAISE EXCEPTION 'Mapped medication required for this narrow route' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_rx_releases(hospital_id,prescription_line_id,encounter_id,patient_id,service_id,rx_id,drug_id,consultation_service_id,doctor_id,release_note) VALUES(tenant,l.id,p_enc,patient,svc,p_rx,l."drugItemId",p_consult,doc,p_note);
 UPDATE cloud_emr.encounters SET status='SUBMITTED',"submittedAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_enc AND status='DRAFT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Submission conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.visits SET status='WAITING_PHARMACY',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=enc."visitId" AND status='WITH_DOCTOR';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit transition conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'HMO_RX_RELEASED','PrescriptionLine',l.id);
 RETURN jsonb_build_object('lineId',l.id,'status','WAITING_PHARMACY','invoiceCreated',false,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.complete_hmo_rx_visit(p_enc text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); r cloud_emr.cloud_hmo_rx_releases%ROWTYPE; enc cloud_emr.encounters%ROWTYPE; n int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_note,''))) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Explicit completion note required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':outpatient-close:'||p_enc,0));
 SELECT * INTO r FROM cloud_emr.cloud_hmo_rx_releases WHERE hospital_id=tenant AND encounter_id=p_enc AND doctor_id=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned release not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':rx:'||r.rx_id,0));
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND "doctorId"=doc AND status='SUBMITTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Submitted encounter required' USING ERRCODE='23505'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.prescriptions p JOIN cloud_emr.prescription_lines l ON l.hospital_id=p.hospital_id AND l."prescriptionId"=p.id WHERE p.hospital_id=tenant AND p.id=r.rx_id AND p.status='DISPENSED' AND l.id=r.prescription_line_id AND l.status='DISPENSED' AND l.quantity=1 AND l."dispensedQty"=1) THEN RAISE EXCEPTION 'Dispensing outstanding' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_consult_services(hospital_id,encounter_id,patient_id,service_id,doctor_id) VALUES(tenant,p_enc,r.patient_id,r.consultation_service_id,doc);
 UPDATE cloud_emr.encounters SET status='LOCKED',"lockedAt"=now() AT TIME ZONE 'UTC',cloud_completion_note=p_note,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_enc AND status='SUBMITTED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Completion conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.visits SET status='COMPLETED',"checkedOutAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=enc."visitId" AND status='WAITING_PHARMACY';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'HMO_RX_REVIEWED','Encounter',p_enc);
 RETURN jsonb_build_object('encounterId',p_enc,'status','LOCKED','clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.issue_hmo_rx_invoice(p_line text,p_enrolment text,p_auth text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); r cloud_emr.cloud_hmo_rx_releases%ROWTYPE; i cloud_emr.prescription_lines%ROWTYPE; disp_time timestamp; e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; a cloud_emr.hmo_authorizations%ROWTYPE; plan_auth boolean; service_day date; label text; iid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit invoice confirmation required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT * INTO r FROM cloud_emr.cloud_hmo_rx_releases WHERE hospital_id=tenant AND prescription_line_id=p_line;
 IF NOT FOUND THEN RAISE EXCEPTION 'Released prescription line not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':lab:'||p_line,0));
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_rx_bills WHERE hospital_id=tenant AND prescription_line_id=p_line) THEN RAISE EXCEPTION 'PrescriptionLine already billed' USING ERRCODE='23505'; END IF;
 SELECT * INTO i FROM cloud_emr.prescription_lines WHERE hospital_id=tenant AND id=r.prescription_line_id AND "prescriptionId"=r.rx_id AND "drugItemId"=r.drug_id AND status='DISPENSED' AND quantity=1 AND "dispensedQty"=1;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=r.encounter_id AND status='LOCKED') THEN RAISE EXCEPTION 'Full dispense and completed encounter required' USING ERRCODE='23505'; END IF;
 SELECT max("dispensedAt") INTO disp_time FROM cloud_emr.dispenses WHERE hospital_id=tenant AND "prescriptionLineId"=i.id AND quantity=1 AND cloud_request_id IS NOT NULL;
 IF disp_time IS NULL OR (SELECT count(*) FROM cloud_emr.dispenses WHERE hospital_id=tenant AND "prescriptionLineId"=i.id)<>1 THEN RAISE EXCEPTION 'Exact dispense ledger required' USING ERRCODE='23505'; END IF;
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment AND patient_id=r.patient_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching enrolment not found' USING ERRCODE='P0002'; END IF;
 service_day:=(disp_time AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date;
 IF service_day<>(now() AT TIME ZONE 'Africa/Lagos')::date OR NOT cloud_core.current_hmo_eligibility(e.id) OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=tenant AND v.enrolment_id=e.id AND v.seq=(SELECT max(seq) FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id) AND v.decision='VERIFIED' AND v.recorded_at<=disp_time AT TIME ZONE 'UTC' AND v.valid_until>=service_day) THEN RAISE EXCEPTION 'Prior eligibility and same-day service required' USING ERRCODE='23505'; END IF;
 SELECT * INTO t FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=e.plan_id AND service_id=r.service_id AND service_day BETWEEN effective_from AND effective_until AND covered_amount>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible tariff required' USING ERRCODE='23505'; END IF;
 SELECT authorization_required INTO plan_auth FROM cloud_emr.cloud_hmo_plans WHERE hospital_id=tenant AND id=e.plan_id AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active plan required' USING ERRCODE='23505'; END IF;
 IF plan_auth OR t.authorization_required OR p_auth IS NOT NULL THEN
  SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=p_auth AND cloud_enrolment_id=e.id AND "patientId"=e.patient_id AND "hmoCompanyId"=e.company_id AND cloud_plan_id=e.plan_id AND "serviceId"=r.service_id AND status='APPROVED' AND "authorizedAt"<=disp_time AND "expiresAt">=disp_time AND "revokedAt" IS NULL AND "verificationCode" IS NOT NULL;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND authorization_id=p_auth) THEN RAISE EXCEPTION 'Unused prior authorization required' USING ERRCODE='23505'; END IF;
 END IF;
 SELECT name INTO label FROM cloud_emr.services WHERE hospital_id=tenant AND id=r.service_id AND "isActive" AND category='OTHER';
 IF NOT FOUND THEN RAISE EXCEPTION 'Active pharmacy service required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",cloud_hmo_rx_prescription_line_id,status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-HMO-RX-'||iid,r.patient_id,r.prescription_line_id,'ISSUED','INSURANCE',t.gross_amount,t.gross_amount,t.gross_amount,'CLOUD_HMO_RECONCILED',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId","drugItemId","hmoAuthorizationId",description,quantity,"unitPrice","totalPrice","approvalStatus",cloud_prescription_line_id) VALUES(tenant,gen_random_uuid()::text,iid,r.service_id,r.drug_id,a.id,label,1,t.gross_amount,t.gross_amount,'APPROVED',r.prescription_line_id);
 INSERT INTO cloud_emr.cloud_hmo_rx_bills(hospital_id,prescription_line_id,encounter_id,invoice_id,patient_id,service_id,enrolment_id,company_id,plan_id,tariff_id,authorization_id,service_time,gross,covered,copay,issued_by) VALUES(tenant,r.prescription_line_id,r.encounter_id,iid,r.patient_id,r.service_id,e.id,e.company_id,e.plan_id,t.id,a.id,disp_time,t.gross_amount,t.covered_amount,t.copay_amount,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_RX_INVOICE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('invoiceId',iid,'gross',t.gross_amount::text,'copay',t.copay_amount::text,'covered',t.covered_amount::text,'status','ISSUED','clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.record_hmo_rx_copay(p_invoice text,p_amount numeric,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); b cloud_emr.cloud_hmo_rx_bills%ROWTYPE; i cloud_emr.invoices%ROWTYPE; p cloud_emr.payments%ROWTYPE; pid text:=gen_random_uuid()::text; ref text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Exact positive cash amount required' USING ERRCODE='22023'; END IF;
 ref:='ZC-HMO-COPAY:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO b FROM cloud_emr.cloud_hmo_rx_bills WHERE hospital_id=tenant AND invoice_id=p_invoice;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pharmacy insurance invoice not found' USING ERRCODE='P0002'; END IF;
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
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_RX_COPAY_RECORDED','Payment',pid);
 RETURN jsonb_build_object('paymentId',pid,'receiptNo','ZC-HMO-COPAY-RCT-'||pid,'replayed',false,'remainingInsurerBalance',b.covered::text);
END $$;
CREATE OR REPLACE FUNCTION cloud_emr.draft_hmo_claim(p_invoice text,p_enrolment text,p_reference text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); i cloud_emr.invoices%ROWTYPE; l cloud_emr.invoice_lines%ROWTYPE; e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; a cloud_emr.hmo_authorizations%ROWTYPE; enc cloud_emr.encounters%ROWTYPE; company_name text; plan_auth boolean; cid text:=gen_random_uuid()::text; service_day date; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date; total_paid numeric; n int; source_enc text; service_time timestamp; lab_bill cloud_emr.cloud_hmo_lab_bills%ROWTYPE; rx_bill cloud_emr.cloud_hmo_rx_bills%ROWTYPE; rx_drug text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Explicit reconciliation reference and notes required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO i FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND "visitId" IS NULL AND ("encounterId" IS NOT NULL OR cloud_hmo_lab_investigation_id IS NOT NULL OR cloud_hmo_rx_prescription_line_id IS NOT NULL);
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
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=source_enc AND "patientId"=e.patient_id AND status='LOCKED' AND "lockedAt" IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Locked service encounter required' USING ERRCODE='23505'; END IF;
 service_time:=coalesce(rx_bill.service_time,lab_bill.service_time,enc."lockedAt");
 service_day:=(service_time AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date;
 IF service_day<>today OR service_time>now() AT TIME ZONE 'UTC' OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=tenant AND v.enrolment_id=e.id AND v.seq=(SELECT max(seq) FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id) AND v.decision='VERIFIED' AND v.recorded_at<=service_time AT TIME ZONE 'UTC' AND v.valid_until>=service_day) THEN RAISE EXCEPTION 'Same-day service with prior attestation required' USING ERRCODE='23505'; END IF;
 SELECT count(*) INTO n FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id;
 IF n<>1 THEN RAISE EXCEPTION 'One reconciled service line required' USING ERRCODE='23505'; END IF;
 SELECT * INTO l FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id AND "serviceId" IS NOT NULL AND "drugItemId" IS NOT DISTINCT FROM rx_drug AND quantity=1 AND "approvalStatus"='APPROVED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Approved catalog service line required' USING ERRCODE='23505'; END IF;
 IF i.cloud_hmo_lab_investigation_id IS NOT NULL AND (l.cloud_investigation_id IS DISTINCT FROM lab_bill.investigation_id OR l."serviceId" IS DISTINCT FROM lab_bill.service_id OR l."hmoAuthorizationId" IS DISTINCT FROM lab_bill.authorization_id) THEN RAISE EXCEPTION 'Laboratory line linkage mismatch' USING ERRCODE='23505'; END IF;
 IF i.cloud_hmo_rx_prescription_line_id IS NOT NULL AND (rx_drug IS NULL OR l.cloud_prescription_line_id IS DISTINCT FROM rx_bill.prescription_line_id OR l."serviceId" IS DISTINCT FROM rx_bill.service_id OR l."hmoAuthorizationId" IS DISTINCT FROM rx_bill.authorization_id) THEN RAISE EXCEPTION 'Pharmacy line linkage mismatch' USING ERRCODE='23505'; END IF;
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
REVOKE ALL ON FUNCTION cloud_emr.configure_hmo_drug_service(text,text),cloud_emr.release_hmo_rx(text,text,text,text),cloud_emr.complete_hmo_rx_visit(text,text),cloud_emr.issue_hmo_rx_invoice(text,text,text,boolean),cloud_emr.record_hmo_rx_copay(text,numeric,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.configure_hmo_drug_service(text,text),cloud_emr.release_hmo_rx(text,text,text,text),cloud_emr.complete_hmo_rx_visit(text,text),cloud_emr.issue_hmo_rx_invoice(text,text,text,boolean),cloud_emr.record_hmo_rx_copay(text,numeric,uuid) TO zak_cloud_runtime;
COMMIT;
