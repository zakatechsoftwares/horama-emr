-- Disposable candidate, routine paid outpatient completion only.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.encounters ADD COLUMN cloud_lab_reviewed_at timestamptz, ADD COLUMN cloud_lab_review_note text, ADD COLUMN cloud_completion_note text;
ALTER TABLE cloud_emr.appointments ADD COLUMN cloud_source_encounter_id text;
ALTER TABLE cloud_emr.appointments ADD FOREIGN KEY(hospital_id,cloud_source_encounter_id,"patientId") REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_followup_source ON cloud_emr.appointments(hospital_id,cloud_source_encounter_id) WHERE cloud_source_encounter_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_followup_doctor_slot ON cloud_emr.appointments(hospital_id,"doctorId",date) WHERE status IN ('PENDING','CONFIRMED') AND "doctorId" IS NOT NULL;
CREATE POLICY close_rx_read ON cloud_emr.prescriptions FOR SELECT TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=prescriptions.hospital_id AND e.id=prescriptions."encounterId" AND e."doctorId"=prescriptions."doctorId" AND e.status='SUBMITTED'));
CREATE POLICY close_encounter_update ON cloud_emr.encounters FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='SUBMITTED')
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status IN ('SUBMITTED','LOCKED'));
CREATE POLICY close_visit_update ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status IN ('WAITING_RESULTS','WAITING_PHARMACY'))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status IN ('WAITING_PHARMACY','COMPLETED'));
CREATE POLICY followup_insert ON cloud_emr.appointments FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='PENDING' AND cloud_source_encounter_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=appointments.hospital_id AND e.id=appointments.cloud_source_encounter_id AND e."patientId"=appointments."patientId" AND e."doctorId"=appointments."doctorId" AND e.status='LOCKED'));
CREATE POLICY close_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('LAB_RESULTS_ACKNOWLEDGED','OUTPATIENT_COMPLETED','FOLLOWUP_REQUESTED') AND "entityId" IS NOT NULL);
-- Only fixed functions can call this helper; no runtime grant.
CREATE FUNCTION cloud_emr.paid_outpatient_invoice(p_enc text,p_patient text)
RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT id FROM cloud_emr.invoices WHERE hospital_id=cloud_core.context_hospital() AND "encounterId"=p_enc AND "patientId"=p_patient AND notes='CLOUD_CONSULTATION' AND status='PAID' AND "balanceDue"=0 AND "paidAmount"="netAmount" AND "isClearedToQueue"
$$;
REVOKE ALL ON FUNCTION cloud_emr.paid_outpatient_invoice(text,text) FROM PUBLIC;
CREATE FUNCTION cloud_emr.review_outpatient_labs(p_enc text,p_ids jsonb,p_note text,p_critical_ack boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; enc cloud_emr.encounters%ROWTYPE; invoice_id text; expected_ids jsonb; n int; next_status cloud_emr."VisitStatus";
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_enc IS NULL OR length(p_enc)>128 OR jsonb_typeof(p_ids) IS DISTINCT FROM 'array' OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 12000 OR p_critical_ack IS NULL THEN RAISE EXCEPTION 'Invalid review' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_ids) NOT BETWEEN 1 AND 200 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_ids) x WHERE jsonb_typeof(x)<>'string') THEN RAISE EXCEPTION 'Explicit result IDs required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':outpatient-close:'||p_enc,0));
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND "doctorId"=actor AND status='SUBMITTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Submitted encounter not found' USING ERRCODE='P0002'; END IF;
 IF enc.cloud_lab_reviewed_at IS NOT NULL THEN RAISE EXCEPTION 'Already reviewed' USING ERRCODE='23505'; END IF;
 PERFORM 1 FROM cloud_emr.visits WHERE hospital_id=tenant AND id=enc."visitId" AND "doctorId"=actor AND status='WAITING_RESULTS';
 IF NOT FOUND THEN RAISE EXCEPTION 'Visit not waiting for results' USING ERRCODE='23505'; END IF;
 invoice_id:=cloud_emr.paid_outpatient_invoice(p_enc,enc."patientId");
 IF invoice_id IS NULL THEN RAISE EXCEPTION 'Paid consultation required' USING ERRCODE='23505'; END IF;
 SELECT jsonb_agg(l.cloud_investigation_id ORDER BY l.cloud_investigation_id) INTO expected_ids FROM cloud_emr.invoice_lines l WHERE l.hospital_id=tenant AND l."invoiceId"=invoice_id AND l.cloud_investigation_id IS NOT NULL;
 IF expected_ids IS NULL OR expected_ids IS DISTINCT FROM (SELECT jsonb_agg(value ORDER BY value) FROM jsonb_array_elements_text(p_ids)) THEN RAISE EXCEPTION 'All billed result IDs required' USING ERRCODE='22023'; END IF;
 -- LEFT JOIN is intentional: unverified/invisible results must block progress.
 IF EXISTS(SELECT 1 FROM cloud_emr.invoice_lines l LEFT JOIN cloud_emr.investigations i ON i.hospital_id=l.hospital_id AND i.id=l.cloud_investigation_id AND i."encounterId"=p_enc AND i."patientId"=enc."patientId" AND i."serviceId"=l."serviceId" AND i."orderedById"=actor AND i.status='COMPLETED' AND i."reviewedByScientist" AND i.cloud_verified_at IS NOT NULL WHERE l.hospital_id=tenant AND l."invoiceId"=invoice_id AND l.cloud_investigation_id IS NOT NULL AND i.id IS NULL) THEN RAISE EXCEPTION 'Verified results outstanding' USING ERRCODE='23505'; END IF;
 IF NOT p_critical_ack AND EXISTS(SELECT 1 FROM cloud_emr.invoice_lines l JOIN cloud_emr.investigations i ON i.hospital_id=l.hospital_id AND i.id=l.cloud_investigation_id WHERE l.hospital_id=tenant AND l."invoiceId"=invoice_id AND i."hasCriticalResult") THEN RAISE EXCEPTION 'Critical result acknowledgment required' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.encounters SET cloud_lab_reviewed_at=now(),cloud_lab_review_note=p_note,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_enc AND status='SUBMITTED' AND cloud_lab_reviewed_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Review conflict' USING ERRCODE='23505'; END IF;
 next_status:='WAITING_RESULTS';
 IF EXISTS(SELECT 1 FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=invoice_id AND cloud_prescription_line_id IS NOT NULL) THEN
  UPDATE cloud_emr.visits SET status='WAITING_PHARMACY',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=enc."visitId" AND status='WAITING_RESULTS';
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Routing conflict' USING ERRCODE='23505'; END IF;
  next_status:='WAITING_PHARMACY';
 END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LAB_RESULTS_ACKNOWLEDGED','Encounter',p_enc);
 RETURN jsonb_build_object('encounterId',p_enc,'reviewed',true,'visitStatus',next_status);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.review_outpatient_labs(text,jsonb,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.review_outpatient_labs(text,jsonb,text,boolean) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.complete_outpatient(p_enc text,p_note text,p_followup timestamptz,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; enc cloud_emr.encounters%ROWTYPE; invoice_id text; appointment_id text; n int;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_enc IS NULL OR length(p_enc)>128 OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 12000 OR (p_followup IS NULL AND p_reason IS NOT NULL) OR (p_followup IS NOT NULL AND (p_followup<=now() OR p_followup>now()+interval '365 days' OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 1 AND 500)) THEN RAISE EXCEPTION 'Invalid completion or follow-up' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':outpatient-close:'||p_enc,0));
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND "doctorId"=actor AND status='SUBMITTED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Submitted encounter not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM cloud_emr.visits WHERE hospital_id=tenant AND id=enc."visitId" AND "patientId"=enc."patientId" AND "doctorId"=actor AND status IN ('WAITING_RESULTS','WAITING_PHARMACY');
 IF NOT FOUND THEN RAISE EXCEPTION 'Visit not eligible for completion' USING ERRCODE='23505'; END IF;
 invoice_id:=cloud_emr.paid_outpatient_invoice(p_enc,enc."patientId");
 IF invoice_id IS NULL THEN RAISE EXCEPTION 'Paid consultation required' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=invoice_id AND cloud_investigation_id IS NOT NULL) AND enc.cloud_lab_reviewed_at IS NULL THEN RAISE EXCEPTION 'Laboratory review outstanding' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoice_lines l LEFT JOIN cloud_emr.prescription_lines r ON r.hospital_id=l.hospital_id AND r.id=l.cloud_prescription_line_id AND r."drugItemId"=l."drugItemId" AND r.quantity=l.quantity AND r."dispensedQty"=r.quantity AND r.status='DISPENSED' LEFT JOIN cloud_emr.prescriptions p ON p.hospital_id=r.hospital_id AND p.id=r."prescriptionId" AND p."encounterId"=p_enc AND p."patientId"=enc."patientId" AND p.status='DISPENSED' WHERE l.hospital_id=tenant AND l."invoiceId"=invoice_id AND l.cloud_prescription_line_id IS NOT NULL AND p.id IS NULL) THEN RAISE EXCEPTION 'Dispensing outstanding' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.encounters SET status='LOCKED',"lockedAt"=now() AT TIME ZONE 'UTC',cloud_completion_note=p_note,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_enc AND status='SUBMITTED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Encounter completion conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.visits SET status='COMPLETED',"checkedOutAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=enc."visitId" AND status IN ('WAITING_RESULTS','WAITING_PHARMACY');
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit completion conflict' USING ERRCODE='23505'; END IF;
 IF p_followup IS NOT NULL THEN
  appointment_id:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.appointments(hospital_id,id,"patientId","doctorId",date,reason,status,"updatedAt",cloud_source_encounter_id)
  VALUES(tenant,appointment_id,enc."patientId",actor,p_followup AT TIME ZONE 'UTC',p_reason,'PENDING',now() AT TIME ZONE 'UTC',p_enc);
  INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'FOLLOWUP_REQUESTED','Appointment',appointment_id);
 END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'OUTPATIENT_COMPLETED','Encounter',p_enc);
 RETURN jsonb_build_object('encounterId',p_enc,'visitStatus','COMPLETED','encounterStatus','LOCKED','appointmentId',appointment_id,'appointmentStatus',CASE WHEN appointment_id IS NOT NULL THEN 'PENDING' ELSE NULL END);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.complete_outpatient(text,text,timestamptz,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.complete_outpatient(text,text,timestamptz,text) TO zak_cloud_runtime;
COMMIT;
