-- Disposable candidate: completed inpatient courses only. No automated medicine orders or returns.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.admissions ADD COLUMN cloud_discharge_medications jsonb, ADD COLUMN cloud_discharge_custody jsonb, ADD COLUMN cloud_discharge_custody_at timestamptz, ADD COLUMN cloud_discharge_custody_by text;
ALTER TABLE cloud_emr.admissions ADD FOREIGN KEY(hospital_id,cloud_discharge_custody_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
ALTER TABLE cloud_emr.admissions ADD CHECK((cloud_discharge_custody_at IS NULL AND cloud_discharge_custody_by IS NULL AND cloud_discharge_custody IS NULL) OR (cloud_discharge_custody_at IS NOT NULL AND cloud_discharge_custody_by IS NOT NULL AND cloud_discharge_custody IS NOT NULL AND cloud_discharge_medications IS NOT NULL));
CREATE POLICY discharge_custody_update ON cloud_emr.admissions FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND cloud_core.assigned_ward("wardId") AND cloud_discharge_requested_at IS NOT NULL AND cloud_discharge_medications IS NOT NULL AND cloud_discharge_custody_at IS NULL)
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND cloud_core.assigned_ward("wardId") AND cloud_discharge_custody_by=cloud_core.clinical_actor('NURSE') AND cloud_discharge_custody_at IS NOT NULL);
CREATE POLICY discharge_reconcile_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('DISCHARGE_MEDICATION_RECONCILED','DISCHARGE_MEDICATION_CUSTODY_CONFIRMED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.request_reconciled_discharge(p_admission text,p_diagnosis text,p_summary text,p_plans jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); a cloud_emr.admissions%ROWTYPE; l record; plan jsonb; expected jsonb; supplied_ids jsonb; result jsonb:='[]'::jsonb; counts record; batches jsonb; n int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_diagnosis IS NULL OR length(trim(p_diagnosis)) NOT BETWEEN 1 AND 2000 OR p_summary IS NULL OR length(trim(p_summary)) NOT BETWEEN 1 AND 12000 OR jsonb_typeof(p_plans) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid reconciliation' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_plans) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Medication plans required' USING ERRCODE='22023'; END IF;
 FOR plan IN SELECT value FROM jsonb_array_elements(p_plans) LOOP
  IF jsonb_typeof(plan) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid plan' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(plan) k WHERE k NOT IN ('lineId','disposition','note')) OR jsonb_typeof(plan->'lineId') IS DISTINCT FROM 'string' OR plan->>'disposition' IS DISTINCT FROM 'END_INPATIENT_COURSE' OR jsonb_typeof(plan->'note') IS DISTINCT FROM 'string' OR length(trim(plan->>'note')) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Explicit completed-course decision required' USING ERRCODE='22023'; END IF;
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND "admittedById"=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible admission not found' USING ERRCODE='P0002'; END IF;
 IF a.cloud_discharge_requested_at IS NOT NULL OR EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves WHERE hospital_id=tenant AND admission_id=p_admission AND completed_at IS NULL) THEN RAISE EXCEPTION 'Discharge or handover already pending' USING ERRCODE='23505'; END IF;
 SELECT jsonb_agg(pl.id ORDER BY pl.id) INTO expected FROM cloud_emr.prescription_lines pl JOIN cloud_emr.prescriptions p ON p.hospital_id=pl.hospital_id AND p.id=pl."prescriptionId" JOIN cloud_emr.encounters e ON e.hospital_id=p.hospital_id AND e.id=p."encounterId" WHERE pl.hospital_id=tenant AND e."admissionId"=p_admission;
 SELECT jsonb_agg(value->>'lineId' ORDER BY value->>'lineId') INTO supplied_ids FROM jsonb_array_elements(p_plans);
 IF expected IS NULL OR expected IS DISTINCT FROM supplied_ids THEN RAISE EXCEPTION 'All inpatient medication lines required' USING ERRCODE='22023'; END IF;
 FOR l IN SELECT pl.* FROM cloud_emr.prescription_lines pl JOIN cloud_emr.prescriptions p ON p.hospital_id=pl.hospital_id AND p.id=pl."prescriptionId" JOIN cloud_emr.encounters e ON e.hospital_id=p.hospital_id AND e.id=p."encounterId" WHERE pl.hospital_id=tenant AND e."admissionId"=p_admission ORDER BY pl.id LOOP
  IF l.status<>'DISPENSED' OR l."dispensedQty"<>l.quantity THEN RAISE EXCEPTION 'Supply reconciliation outstanding' USING ERRCODE='23505'; END IF;
  SELECT coalesce(sum(s.units),0) AS scheduled, count(*) FILTER(WHERE m.id IS NULL) AS outstanding, coalesce(sum(m.cloud_given_units),0) AS given, count(*) FILTER(WHERE m.status='MISSED') AS missed, count(*) FILTER(WHERE m.status='REFUSED') AS refused INTO counts FROM cloud_emr.cloud_mar_doses s LEFT JOIN cloud_emr.medication_administrations m ON m.hospital_id=s.hospital_id AND m.cloud_dose_id=s.id WHERE s.hospital_id=tenant AND s.line_id=l.id;
  IF counts.scheduled<>l.quantity OR counts.outstanding<>0 THEN RAISE EXCEPTION 'Unresolved scheduled doses' USING ERRCODE='23505'; END IF;
  IF EXISTS(SELECT 1 FROM cloud_emr.dispenses d LEFT JOIN cloud_emr.cloud_mar_receipts r ON r.hospital_id=d.hospital_id AND r.dispense_id=d.id WHERE d.hospital_id=tenant AND d."prescriptionLineId"=l.id AND r.dispense_id IS NULL) THEN RAISE EXCEPTION 'Unconfirmed ward medication receipt' USING ERRCODE='23505'; END IF;
  SELECT jsonb_agg(jsonb_build_object('dispenseId',d.id,'batch',d."batchNumber",'suppliedUnits',d.quantity,'remainingUnits',d.quantity-(SELECT coalesce(sum(m.cloud_given_units),0) FROM cloud_emr.medication_administrations m WHERE m.hospital_id=d.hospital_id AND m.cloud_dispense_id=d.id)) ORDER BY d.id) INTO batches FROM cloud_emr.dispenses d WHERE d.hospital_id=tenant AND d."prescriptionLineId"=l.id;
  IF batches IS NULL OR (SELECT sum((x->>'suppliedUnits')::int) FROM jsonb_array_elements(batches) x)<>l.quantity OR (SELECT sum((x->>'remainingUnits')::int) FROM jsonb_array_elements(batches) x)<>l.quantity-counts.given OR EXISTS(SELECT 1 FROM jsonb_array_elements(batches) x WHERE (x->>'remainingUnits')::int<0) THEN RAISE EXCEPTION 'Supply discrepancy' USING ERRCODE='23505'; END IF;
  SELECT value INTO plan FROM jsonb_array_elements(p_plans) WHERE value->>'lineId'=l.id;
  result:=result||jsonb_build_array(jsonb_build_object('lineId',l.id,'drugName',l."drugName",'dose',l.dose,'route',l.route,'frequency',l.frequency,'prescribedUnits',l.quantity,'givenUnits',counts.given,'missedDoses',counts.missed,'refusedDoses',counts.refused,'remainingUnits',l.quantity-counts.given,'batches',batches,'disposition',plan->>'disposition','note',plan->>'note'));
 END LOOP;
 UPDATE cloud_emr.admissions SET "finalDiagnosis"=p_diagnosis,"dischargeSummary"=p_summary,cloud_discharge_requested_at=now(),cloud_discharge_requested_by=doc,cloud_discharge_medications=result,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_discharge_requested_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Discharge conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'DISCHARGE_MEDICATION_RECONCILED','Admission',p_admission),(tenant,gen_random_uuid()::text,doc,'DISCHARGE_REQUESTED','Admission',p_admission);
 RETURN jsonb_build_object('admissionId',p_admission,'status','PENDING_MEDICATION_CUSTODY','medications',result);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.request_reconciled_discharge(text,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.request_reconciled_discharge(text,text,text,jsonb) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.confirm_discharge_custody(p_admission text,p_counts jsonb,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); nurse text:=cloud_core.clinical_actor('NURSE'); a cloud_emr.admissions%ROWTYPE; expected jsonb; actual jsonb; item jsonb; n int;
BEGIN
 IF nurse IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_counts) IS DISTINCT FROM 'array' OR p_note IS NULL OR length(trim(p_note)) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Physical custody counts and note required' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_counts) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Invalid custody counts' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_counts) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid custody item' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(item) k WHERE k NOT IN ('dispenseId','remainingUnits')) OR jsonb_typeof(item->'dispenseId') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'remainingUnits') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid count fields' USING ERRCODE='22023'; END IF;
  IF (item->>'remainingUnits')::numeric NOT BETWEEN 0 AND 100000 OR (item->>'remainingUnits')::numeric<>trunc((item->>'remainingUnits')::numeric) THEN RAISE EXCEPTION 'Invalid count' USING ERRCODE='22023'; END IF;
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_core.assigned_ward("wardId") AND cloud_discharge_requested_at IS NOT NULL AND cloud_discharge_medications IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pending medication discharge not found' USING ERRCODE='P0002'; END IF;
 IF a.cloud_discharge_custody_at IS NOT NULL THEN RAISE EXCEPTION 'Custody already documented' USING ERRCODE='23505'; END IF;
 SELECT jsonb_agg(jsonb_build_object('dispenseId',b->>'dispenseId','remainingUnits',(b->>'remainingUnits')::int) ORDER BY b->>'dispenseId') INTO expected FROM jsonb_array_elements(a.cloud_discharge_medications) l CROSS JOIN LATERAL jsonb_array_elements(l->'batches') b;
 SELECT jsonb_agg(jsonb_build_object('dispenseId',value->>'dispenseId','remainingUnits',(value->>'remainingUnits')::numeric::int) ORDER BY value->>'dispenseId') INTO actual FROM jsonb_array_elements(p_counts);
 IF expected IS NULL OR expected IS DISTINCT FROM actual THEN RAISE EXCEPTION 'Physical count does not match reconciliation' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.admissions SET cloud_discharge_custody=jsonb_build_object('counts',actual,'note',p_note),cloud_discharge_custody_at=now(),cloud_discharge_custody_by=nurse,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_discharge_custody_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Custody conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,nurse,'DISCHARGE_MEDICATION_CUSTODY_CONFIRMED','Admission',p_admission);
 RETURN jsonb_build_object('admissionId',p_admission,'status','PENDING_CHECKOUT');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.confirm_discharge_custody(text,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.confirm_discharge_custody(text,jsonb,text) TO zak_cloud_runtime;
CREATE OR REPLACE FUNCTION cloud_emr.checkout_discharge(p_admission text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); nurse text:=cloud_core.clinical_actor('NURSE'); a cloud_emr.admissions%ROWTYPE; n int;
BEGIN
 IF nurse IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Actual departure and bed readiness confirmation required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_core.assigned_ward("wardId") AND cloud_discharge_requested_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pending discharge not found' USING ERRCODE='P0002'; END IF;
 IF a.cloud_discharge_medications IS NOT NULL AND a.cloud_discharge_custody_at IS NULL THEN RAISE EXCEPTION 'Medication custody confirmation outstanding' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.beds SET status='AVAILABLE' WHERE hospital_id=tenant AND id=a."bedId" AND "wardId"=a."wardId" AND status='OCCUPIED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Bed release conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.admissions SET status='DISCHARGED',"dischargeDate"=now() AT TIME ZONE 'UTC',cloud_checked_out_by=nurse,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_discharge_requested_at IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Discharge conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,nurse,'DISCHARGE_COMPLETED','Admission',p_admission);
 RETURN jsonb_build_object('admissionId',p_admission,'status','DISCHARGED','releasedBedId',a."bedId");
END $$;

CREATE OR REPLACE FUNCTION cloud_emr.read_discharge_summary(p_admission text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE result jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('admissionId',id,'patientId',"patientId",'status',status,'finalDiagnosis',"finalDiagnosis",'dischargeSummary',"dischargeSummary",'dischargeDate',"dischargeDate",'requestedAt',cloud_discharge_requested_at,'requestedBy',cloud_discharge_requested_by,'checkedOutBy',cloud_checked_out_by,'medicationReconciliation',cloud_discharge_medications,'custodyConfirmation',cloud_discharge_custody,'custodyConfirmedAt',cloud_discharge_custody_at) INTO result FROM cloud_emr.admissions WHERE hospital_id=cloud_core.context_hospital() AND id=p_admission AND cloud_discharge_requested_at IS NOT NULL AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Discharge summary not found' USING ERRCODE='P0002'; END IF;
 RETURN result;
END $$;

COMMIT;
