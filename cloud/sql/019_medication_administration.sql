-- Disposable inpatient MAR. Explicit whole-unit schedules; never infer dosing.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY mar_nurse_rx_read ON cloud_emr.prescriptions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.admissions a ON a.hospital_id=e.hospital_id AND a.id=e."admissionId" AND a."patientId"=e."patientId" WHERE e.hospital_id=prescriptions.hospital_id AND e.id=prescriptions."encounterId" AND e."patientId"=prescriptions."patientId" AND e.type='INPATIENT' AND e.status='LOCKED' AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId")));
-- Uses existing admission-scoped encounter and prescription visibility.
CREATE FUNCTION cloud_emr.mar_admission(p_line text,p_kind text) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT a.id FROM cloud_emr.prescription_lines l JOIN cloud_emr.prescriptions p ON p.hospital_id=l.hospital_id AND p.id=l."prescriptionId"
 JOIN cloud_emr.encounters e ON e.hospital_id=p.hospital_id AND e.id=p."encounterId" AND e."patientId"=p."patientId"
 JOIN cloud_emr.admissions a ON a.hospital_id=e.hospital_id AND a.id=e."admissionId" AND a."patientId"=e."patientId"
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.id=p_line AND p.cloud_request_id IS NOT NULL AND e.cloud_round_request_id IS NOT NULL AND e.type='INPATIENT' AND e.status='LOCKED' AND a.status='ACTIVE'
 AND p.status IN ('PENDING','PARTIAL','DISPENSED') AND l.status IN ('PENDING','PARTIAL','DISPENSED')
 AND ((p_kind='DOCTOR' AND a."admittedById"=cloud_core.clinical_actor('DOCTOR') AND p."doctorId"=a."admittedById") OR (p_kind='NURSE' AND cloud_core.assigned_ward(a."wardId")))
$$;
REVOKE ALL ON FUNCTION cloud_emr.mar_admission(text,text) FROM PUBLIC;
CREATE TABLE cloud_emr.cloud_mar_doses (
 hospital_id uuid NOT NULL, id text NOT NULL, line_id text NOT NULL, due_at timestamptz NOT NULL,
 units int NOT NULL CHECK(units BETWEEN 1 AND 100000), scheduled_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,id), UNIQUE(hospital_id,line_id,due_at), UNIQUE(hospital_id,id,line_id),
 FOREIGN KEY(hospital_id,line_id) REFERENCES cloud_emr.prescription_lines(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,scheduled_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_mar_doses ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_mar_doses FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_mar_doses FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY mar_dose_read ON cloud_emr.cloud_mar_doses FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_emr.mar_admission(line_id,'DOCTOR') IS NOT NULL OR cloud_emr.mar_admission(line_id,'NURSE') IS NOT NULL));
CREATE POLICY mar_dose_insert ON cloud_emr.cloud_mar_doses FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND scheduled_by=cloud_core.clinical_actor('DOCTOR') AND cloud_emr.mar_admission(line_id,'DOCTOR') IS NOT NULL);
CREATE POLICY mar_dispense_read ON cloud_emr.dispenses FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND cloud_lot_id IS NOT NULL AND (cloud_emr.mar_admission("prescriptionLineId",'NURSE') IS NOT NULL OR cloud_emr.mar_admission("prescriptionLineId",'DOCTOR') IS NOT NULL));
ALTER TABLE cloud_emr.dispenses ADD UNIQUE(hospital_id,id,"prescriptionLineId");
CREATE TABLE cloud_emr.cloud_mar_receipts (
 hospital_id uuid NOT NULL, dispense_id text NOT NULL, line_id text NOT NULL, received_by text NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,dispense_id),
 FOREIGN KEY(hospital_id,dispense_id,line_id) REFERENCES cloud_emr.dispenses(hospital_id,id,"prescriptionLineId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,received_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_mar_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_mar_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_mar_receipts FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY mar_receipt_read ON cloud_emr.cloud_mar_receipts FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_emr.mar_admission(line_id,'DOCTOR') IS NOT NULL OR cloud_emr.mar_admission(line_id,'NURSE') IS NOT NULL));
CREATE POLICY mar_receipt_insert ON cloud_emr.cloud_mar_receipts FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND received_by=cloud_core.clinical_actor('NURSE') AND cloud_emr.mar_admission(line_id,'NURSE') IS NOT NULL);
ALTER TABLE cloud_emr.medication_administrations ADD COLUMN cloud_dose_id text, ADD COLUMN cloud_dispense_id text, ADD COLUMN cloud_given_units int;
ALTER TABLE cloud_emr.medication_administrations ADD FOREIGN KEY(hospital_id,cloud_dose_id,"prescriptionLineId") REFERENCES cloud_emr.cloud_mar_doses(hospital_id,id,line_id) ON DELETE RESTRICT;
ALTER TABLE cloud_emr.medication_administrations ADD FOREIGN KEY(hospital_id,cloud_dispense_id,"prescriptionLineId") REFERENCES cloud_emr.dispenses(hospital_id,id,"prescriptionLineId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.medication_administrations ADD CHECK(cloud_dose_id IS NULL OR (status='GIVEN' AND cloud_dispense_id IS NOT NULL AND cloud_given_units IS NOT NULL AND cloud_given_units>0) OR (status IN ('MISSED','REFUSED') AND cloud_dispense_id IS NULL AND cloud_given_units IS NULL AND notes IS NOT NULL AND length(trim(notes))>0));
CREATE UNIQUE INDEX cloud_mar_once ON cloud_emr.medication_administrations(hospital_id,cloud_dose_id) WHERE cloud_dose_id IS NOT NULL;
CREATE POLICY mar_admin_read ON cloud_emr.medication_administrations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_dose_id IS NOT NULL AND (cloud_emr.mar_admission("prescriptionLineId",'DOCTOR') IS NOT NULL OR cloud_emr.mar_admission("prescriptionLineId",'NURSE') IS NOT NULL));
CREATE POLICY mar_admin_insert ON cloud_emr.medication_administrations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_dose_id IS NOT NULL AND "administeredById"=cloud_core.clinical_actor('NURSE') AND cloud_emr.mar_admission("prescriptionLineId",'NURSE') IS NOT NULL);
CREATE POLICY mar_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('MAR_SCHEDULE_CREATED','MAR_SUPPLY_RECEIVED','MAR_DOSE_RECORDED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);

CREATE FUNCTION cloud_emr.schedule_mar(p_line text,p_schedule jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; aid text; line_qty int; entry jsonb; due timestamptz; u int; total bigint:=0; ids jsonb:='[]'::jsonb; dose_id text;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_schedule) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Explicit schedule required' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_schedule) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid schedule size' USING ERRCODE='22023'; END IF;
 aid:=cloud_emr.mar_admission(p_line,'DOCTOR');
 IF aid IS NULL THEN RAISE EXCEPTION 'Eligible line not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||aid,0));
 IF cloud_emr.mar_admission(p_line,'DOCTOR') IS DISTINCT FROM aid THEN RAISE EXCEPTION 'Admission no longer eligible' USING ERRCODE='P0002'; END IF;
 SELECT quantity INTO line_qty FROM cloud_emr.prescription_lines WHERE hospital_id=tenant AND id=p_line;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_mar_doses WHERE hospital_id=tenant AND line_id=p_line) THEN RAISE EXCEPTION 'Schedule already exists' USING ERRCODE='23505'; END IF;
 FOR entry IN SELECT value FROM jsonb_array_elements(p_schedule) LOOP
  IF jsonb_typeof(entry) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid dose' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(entry) k WHERE k NOT IN ('dueAt','units')) OR jsonb_typeof(entry->'dueAt') IS DISTINCT FROM 'string' OR (entry->>'dueAt') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$' OR jsonb_typeof(entry->'units') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid dose fields' USING ERRCODE='22023'; END IF;
  IF (entry->>'units')::numeric NOT BETWEEN 1 AND 100000 OR (entry->>'units')::numeric<>trunc((entry->>'units')::numeric) THEN RAISE EXCEPTION 'Whole supplied units required' USING ERRCODE='22023'; END IF;
  due:=(entry->>'dueAt')::timestamptz; u:=(entry->>'units')::numeric::int;
  IF due<now() OR due>now()+interval '30 days' THEN RAISE EXCEPTION 'Schedule outside candidate window' USING ERRCODE='22023'; END IF;
  total:=total+u; IF total>line_qty THEN RAISE EXCEPTION 'Schedule exceeds prescription' USING ERRCODE='22023'; END IF;
  dose_id:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.cloud_mar_doses(hospital_id,id,line_id,due_at,units,scheduled_by) VALUES(tenant,dose_id,p_line,due,u,actor);
  ids:=ids||jsonb_build_array(jsonb_build_object('id',dose_id,'dueAt',due,'units',u));
 END LOOP;
 IF total<>line_qty THEN RAISE EXCEPTION 'Schedule must account for full prescribed quantity' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'MAR_SCHEDULE_CREATED','PrescriptionLine',p_line);
 RETURN ids;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.schedule_mar(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.schedule_mar(text,jsonb) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.receive_mar_supply(p_dispense text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; d cloud_emr.dispenses%ROWTYPE; aid text;
BEGIN
 actor:=cloud_core.clinical_actor('NURSE');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM cloud_emr.dispenses WHERE hospital_id=tenant AND id=p_dispense AND cloud_request_id IS NOT NULL AND cloud_lot_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible supply not found' USING ERRCODE='P0002'; END IF;
 aid:=cloud_emr.mar_admission(d."prescriptionLineId",'NURSE');
 IF aid IS NULL THEN RAISE EXCEPTION 'Assigned admission not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||aid,0));
 IF cloud_emr.mar_admission(d."prescriptionLineId",'NURSE') IS DISTINCT FROM aid THEN RAISE EXCEPTION 'Admission no longer eligible' USING ERRCODE='P0002'; END IF;
 IF d."expiryDate" IS NULL OR d."expiryDate"::date<=(now() AT TIME ZONE 'Africa/Lagos')::date THEN RAISE EXCEPTION 'Expired supply' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.cloud_mar_receipts(hospital_id,dispense_id,line_id,received_by) VALUES(tenant,d.id,d."prescriptionLineId",actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'MAR_SUPPLY_RECEIVED','Dispense',d.id);
 RETURN jsonb_build_object('dispenseId',d.id,'received',true,'quantity',d.quantity);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.receive_mar_supply(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.receive_mar_supply(text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_mar_dose(p_dose text,p_status text,p_dispense text,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; dose cloud_emr.cloud_mar_doses%ROWTYPE; d cloud_emr.dispenses%ROWTYPE; aid text; oid text:=gen_random_uuid()::text; used bigint;
BEGIN
 actor:=cloud_core.clinical_actor('NURSE');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('GIVEN','MISSED','REFUSED') OR p_note IS NULL OR length(p_note)>4000 OR (p_status<>'GIVEN' AND (length(trim(p_note))=0 OR p_dispense IS NOT NULL)) OR (p_status='GIVEN' AND p_dispense IS NULL) THEN RAISE EXCEPTION 'Invalid administration documentation' USING ERRCODE='22023'; END IF;
 SELECT * INTO dose FROM cloud_emr.cloud_mar_doses WHERE hospital_id=tenant AND id=p_dose;
 IF NOT FOUND THEN RAISE EXCEPTION 'Dose not found' USING ERRCODE='P0002'; END IF;
 aid:=cloud_emr.mar_admission(dose.line_id,'NURSE');
 IF aid IS NULL THEN RAISE EXCEPTION 'Assigned dose not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||aid,0));
 IF cloud_emr.mar_admission(dose.line_id,'NURSE') IS DISTINCT FROM aid THEN RAISE EXCEPTION 'Admission no longer eligible' USING ERRCODE='P0002'; END IF;
 IF dose.due_at>now() THEN RAISE EXCEPTION 'Dose not due' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.medication_administrations WHERE hospital_id=tenant AND cloud_dose_id=p_dose) THEN RAISE EXCEPTION 'Dose already documented' USING ERRCODE='23505'; END IF;
 IF p_status='GIVEN' THEN
  SELECT disp.* INTO d FROM cloud_emr.dispenses disp JOIN cloud_emr.cloud_mar_receipts r ON r.hospital_id=disp.hospital_id AND r.dispense_id=disp.id AND r.line_id=disp."prescriptionLineId" WHERE disp.hospital_id=tenant AND disp.id=p_dispense AND disp."prescriptionLineId"=dose.line_id AND disp."expiryDate"::date>(now() AT TIME ZONE 'Africa/Lagos')::date;
  IF NOT FOUND THEN RAISE EXCEPTION 'Received unexpired supply required' USING ERRCODE='22023'; END IF;
  SELECT coalesce(sum(cloud_given_units),0) INTO used FROM cloud_emr.medication_administrations WHERE hospital_id=tenant AND cloud_dispense_id=p_dispense AND status='GIVEN';
  IF used+dose.units>d.quantity THEN RAISE EXCEPTION 'Insufficient received units' USING ERRCODE='23505'; END IF;
 END IF;
 INSERT INTO cloud_emr.medication_administrations(hospital_id,id,"prescriptionLineId","administeredById",status,notes,cloud_dose_id,cloud_dispense_id,cloud_given_units)
 VALUES(tenant,oid,dose.line_id,actor,p_status::cloud_emr."AdministrationStatus",p_note,p_dose,p_dispense,CASE WHEN p_status='GIVEN' THEN dose.units ELSE NULL END);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'MAR_DOSE_RECORDED','MedicationAdministration',oid);
 RETURN jsonb_build_object('id',oid,'doseId',p_dose,'status',p_status);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_mar_dose(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_mar_dose(text,text,text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_mar(p_admission text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE output jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM cloud_emr.admissions WHERE hospital_id=cloud_core.context_hospital() AND id=p_admission AND status='ACTIVE' AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Active admission not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO output FROM (SELECT l.id AS "lineId",l."drugName",l.dose,l.frequency,l.duration,l.route,l.quantity,l."dispensedQty",
 (SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'dueAt',s.due_at,'units',s.units,'status',m.status,'recordedBy',m."administeredById",'recordedAt',m."administeredAt",'notes',m.notes) ORDER BY s.due_at),'[]'::jsonb) FROM cloud_emr.cloud_mar_doses s LEFT JOIN cloud_emr.medication_administrations m ON m.hospital_id=s.hospital_id AND m.cloud_dose_id=s.id WHERE s.hospital_id=l.hospital_id AND s.line_id=l.id) AS doses,
 (SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'batch',d."batchNumber",'expiry',d."expiryDate",'quantity',d.quantity,'received',r.dispense_id IS NOT NULL,'remaining',d.quantity-(SELECT coalesce(sum(m.cloud_given_units),0) FROM cloud_emr.medication_administrations m WHERE m.hospital_id=d.hospital_id AND m.cloud_dispense_id=d.id))),'[]'::jsonb) FROM cloud_emr.dispenses d LEFT JOIN cloud_emr.cloud_mar_receipts r ON r.hospital_id=d.hospital_id AND r.dispense_id=d.id WHERE d.hospital_id=l.hospital_id AND d."prescriptionLineId"=l.id AND d.cloud_request_id IS NOT NULL) AS supply
 FROM cloud_emr.prescription_lines l WHERE l.hospital_id=cloud_core.context_hospital() AND (cloud_emr.mar_admission(l.id,'DOCTOR')=p_admission OR cloud_emr.mar_admission(l.id,'NURSE')=p_admission) ORDER BY l.id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_mar(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_mar(text) TO zak_cloud_runtime;
COMMIT;
