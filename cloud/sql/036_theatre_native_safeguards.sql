-- Native preoperative observations, elective cancellation and discharge reconciliation guard.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.theatre_admission_holds(
 hospital_id uuid NOT NULL,case_id text NOT NULL,admission_id text NOT NULL,
 PRIMARY KEY(hospital_id,case_id),
 FOREIGN KEY(hospital_id,case_id) REFERENCES cloud_emr.theater_cases(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,admission_id) REFERENCES cloud_emr.admissions(hospital_id,id) ON DELETE RESTRICT
);
CREATE INDEX theatre_hold_admission ON cloud_core.theatre_admission_holds(hospital_id,admission_id);
ALTER TABLE cloud_core.theatre_admission_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.theatre_admission_holds FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.theatre_admission_holds FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY theatre_hold_owner ON cloud_core.theatre_admission_holds FOR ALL TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(hospital_id=cloud_core.context_hospital());
CREATE FUNCTION cloud_core.sync_theatre_hold() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 IF NEW.cloud_booking_request IS NOT NULL AND NEW."admissionId" IS NOT NULL THEN
  IF TG_OP='INSERT' AND NEW.status='SCHEDULED' THEN
   INSERT INTO cloud_core.theatre_admission_holds(hospital_id,case_id,admission_id) VALUES(NEW.hospital_id,NEW.id,NEW."admissionId");
  ELSIF TG_OP='UPDATE' AND NEW.status='CANCELLED' AND OLD.status='SCHEDULED' THEN
   DELETE FROM cloud_core.theatre_admission_holds WHERE hospital_id=NEW.hospital_id AND case_id=NEW.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Missing theatre hold' USING ERRCODE='23505'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cloud_core.sync_theatre_hold() FROM PUBLIC;
CREATE TRIGGER cloud_theatre_hold AFTER INSERT OR UPDATE OF status ON cloud_emr.theater_cases FOR EACH ROW EXECUTE FUNCTION cloud_core.sync_theatre_hold();
CREATE FUNCTION cloud_core.guard_theatre_discharge() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 IF (OLD.cloud_discharge_requested_at IS NULL AND NEW.cloud_discharge_requested_at IS NOT NULL) OR (OLD.status IS DISTINCT FROM NEW.status AND NEW.status='DISCHARGED') THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.hospital_id::text||':admission:'||NEW.id,0));
  IF EXISTS(SELECT 1 FROM cloud_core.theatre_admission_holds h WHERE h.hospital_id=NEW.hospital_id AND h.admission_id=NEW.id) THEN RAISE EXCEPTION 'Reconcile pending theatre booking before routine EMR discharge' USING ERRCODE='23505'; END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cloud_core.guard_theatre_discharge() FROM PUBLIC;
CREATE TRIGGER cloud_theatre_discharge_guard BEFORE UPDATE ON cloud_emr.admissions FOR EACH ROW EXECUTE FUNCTION cloud_core.guard_theatre_discharge();
ALTER TABLE cloud_emr.theater_cases ADD COLUMN cloud_cancelled_at timestamptz, ADD COLUMN cloud_cancelled_by text;
ALTER TABLE cloud_emr.theater_cases ADD FOREIGN KEY(hospital_id,cloud_cancelled_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
CREATE POLICY theatre_cancel_update ON cloud_emr.theater_cases FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_booking_request IS NOT NULL AND status='SCHEDULED' AND "surgeonId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='CANCELLED' AND cloud_cancelled_by=cloud_core.clinical_actor('DOCTOR') AND "surgeonId"=cloud_cancelled_by AND cloud_cancelled_at IS NOT NULL AND "cancelReason" IS NOT NULL);
CREATE POLICY theatre_cancel_slot_delete ON cloud_emr.cloud_theatre_slots FOR DELETE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_slots.hospital_id AND c.id=cloud_theatre_slots.case_id AND c.status='CANCELLED' AND c.cloud_cancelled_by=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY theatre_native_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('THEATRE_CASE_CANCELLED','THEATRE_PREOP_OBSERVATION') AND entity='TheaterCase' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.cancel_theatre(p_case text,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; n int;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Cancellation reason required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':theatre-schedule',0));
 UPDATE cloud_emr.theater_cases SET status='CANCELLED',"cancelReason"=p_reason,cloud_cancelled_at=now(),cloud_cancelled_by=doc,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND status='SCHEDULED' AND "signInConfirmedAt" IS NULL AND "timeOutConfirmedAt" IS NULL AND "operationNoteId" IS NULL AND "billingInvoiceLineId" IS NULL AND "autoOrderedServiceId" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Case cannot be cancelled by this candidate' USING ERRCODE='23505'; END IF;
 DELETE FROM cloud_emr.cloud_theatre_slots WHERE hospital_id=tenant AND case_id=p_case;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>5 THEN RAISE EXCEPTION 'Incomplete resource reconciliation' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_CASE_CANCELLED','TheaterCase',p_case);
 RETURN jsonb_build_object('caseId',p_case,'status','CANCELLED','releasedSlots',n,'clinicalClearanceGranted',false,'financialReversalRequired',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.cancel_theatre(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.cancel_theatre(text,text) TO zak_cloud_runtime;
ALTER TABLE cloud_emr.anaesthesia_observations ADD COLUMN cloud_observation_phase text CHECK(cloud_observation_phase IS NULL OR cloud_observation_phase='PREOP'), ADD COLUMN cloud_request_id uuid;
CREATE UNIQUE INDEX cloud_preop_observation_request ON cloud_emr.anaesthesia_observations(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY theatre_native_observation_read ON cloud_emr.anaesthesia_observations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_observation_phase='PREOP' AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=anaesthesia_observations.hospital_id AND a.id=anaesthesia_observations."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY theatre_native_observation_insert ON cloud_emr.anaesthesia_observations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_observation_phase='PREOP' AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases c ON c.hospital_id=a.hospital_id AND c.id=a."theaterCaseId" WHERE a.hospital_id=anaesthesia_observations.hospital_id AND a.id=anaesthesia_observations."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND a.status='PREOP' AND a."anaesthesiaStartTime" IS NULL AND c.status='SCHEDULED'));
CREATE FUNCTION cloud_emr.record_preop_observation(p_case text,p_data jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; aid text; oid text:=gen_random_uuid()::text; k text; n numeric;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>10000 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) j WHERE j NOT IN ('systolic','diastolic','pulse','spo2','respiratoryRate','temperature','notes')) OR NOT cloud_core.rehearsal_text(p_data,'notes',4000) THEN RAISE EXCEPTION 'Invalid observation fields' USING ERRCODE='22023'; END IF;
 IF NOT (p_data ?| ARRAY['systolic','diastolic','pulse','spo2','respiratoryRate','temperature']) THEN RAISE EXCEPTION 'At least one measured observation required' USING ERRCODE='22023'; END IF;
 FOR k IN SELECT key FROM jsonb_each(p_data) WHERE key<>'notes' LOOP
  IF jsonb_typeof(p_data->k)<>'number' THEN RAISE EXCEPTION 'Numeric measurement required' USING ERRCODE='22023'; END IF;
  n:=(p_data->>k)::numeric;
  IF (k IN ('systolic','diastolic','pulse','respiratoryRate') AND n<>trunc(n)) OR n<0 OR (k IN ('systolic','pulse') AND n>350) OR (k='diastolic' AND n>300) OR (k='respiratoryRate' AND n>150) OR (k='spo2' AND n>100) OR (k='temperature' AND (n<15 OR n>50 OR n<>round(n,1))) THEN RAISE EXCEPTION 'Measurement outside storage bounds' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF (p_data ? 'systolic') AND (p_data ? 'diastolic') AND (p_data->>'diastolic')::numeric>(p_data->>'systolic')::numeric THEN RAISE EXCEPTION 'Inconsistent pressure measurements' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "anaesthetistId"=doc AND cloud_booking_request IS NOT NULL AND status='SCHEDULED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned scheduled case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT a.id INTO aid FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases t ON t.hospital_id=a.hospital_id AND t.id=a."theaterCaseId" WHERE a.hospital_id=tenant AND t.id=p_case AND t.status='SCHEDULED' AND a."anaesthetistId"=doc AND a.status='PREOP' AND a."anaesthesiaStartTime" IS NULL AND a.cloud_preop_assessed_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Preoperative record not available' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.anaesthesia_observations(hospital_id,id,"anaesthesiaRecordId","recordedById","observationTime","systolicBp","diastolicBp","pulseBpm",spo2,"respiratoryRate","temperatureC",notes,cloud_observation_phase,cloud_request_id)
 VALUES(tenant,oid,aid,doc,clock_timestamp() AT TIME ZONE 'UTC',(p_data->>'systolic')::int,(p_data->>'diastolic')::int,(p_data->>'pulse')::int,(p_data->>'spo2')::double precision,(p_data->>'respiratoryRate')::int,(p_data->>'temperature')::numeric,p_data->>'notes','PREOP',p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_PREOP_OBSERVATION','TheaterCase',p_case);
 RETURN jsonb_build_object('id',oid,'caseId',p_case,'anaesthesiaRecordId',aid,'phase','PREOP','clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.read_preop_observations(p_case text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); aid text; result jsonb;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 SELECT a.id INTO aid FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases t ON t.hospital_id=a.hospital_id AND t.id=a."theaterCaseId" WHERE a.hospital_id=tenant AND t.id=p_case AND a."anaesthetistId"=doc AND t."anaesthetistId"=doc AND a.cloud_preop_assessed_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned preop record not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(o)-'hospital_id'-'cloud_request_id' ORDER BY "observationTime",id),'[]'::jsonb) INTO result FROM cloud_emr.anaesthesia_observations o WHERE hospital_id=tenant AND "anaesthesiaRecordId"=aid AND cloud_observation_phase='PREOP';
 RETURN jsonb_build_object('caseId',p_case,'observations',result,'clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_preop_observation(text,jsonb,uuid),cloud_emr.read_preop_observations(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_preop_observation(text,jsonb,uuid),cloud_emr.read_preop_observations(text) TO zak_cloud_runtime;
COMMIT;
