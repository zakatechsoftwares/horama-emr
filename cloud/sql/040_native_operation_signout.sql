-- Native operative documentation and sign-out candidate. Not an authorization to operate.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.operation_notes ADD COLUMN cloud_case_id text, ADD COLUMN cloud_outcome text CHECK(cloud_outcome IS NULL OR cloud_outcome IN ('PERFORMED','INTERRUPTED'));
ALTER TABLE cloud_emr.operation_notes ADD FOREIGN KEY(hospital_id,cloud_case_id,"patientId","admissionId","encounterId") REFERENCES cloud_emr.theater_cases(hospital_id,id,"patientId","admissionId","encounterId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.operation_notes ADD CHECK(cloud_case_id IS NULL OR ("admissionId" IS NOT NULL AND "encounterId" IS NOT NULL AND cloud_outcome IS NOT NULL));
ALTER TABLE cloud_emr.operation_notes ADD UNIQUE(hospital_id,id,"patientId","admissionId","encounterId");
ALTER TABLE cloud_emr.theater_cases ADD FOREIGN KEY(hospital_id,"operationNoteId","patientId","admissionId","encounterId") REFERENCES cloud_emr.operation_notes(hospital_id,id,"patientId","admissionId","encounterId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX native_operation_per_case ON cloud_emr.operation_notes(hospital_id,cloud_case_id) WHERE cloud_case_id IS NOT NULL;
CREATE TABLE cloud_emr.cloud_theatre_outcomes(
 hospital_id uuid NOT NULL,case_id text NOT NULL,outcome text NOT NULL CHECK(outcome IN ('PERFORMED','INTERRUPTED','NOT_PERFORMED')), notes text NOT NULL CHECK(length(trim(notes)) BETWEEN 1 AND 12000), actor_id text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,case_id),
 FOREIGN KEY(hospital_id,case_id) REFERENCES cloud_emr.theater_cases(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_theatre_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_theatre_outcomes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_theatre_outcomes FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY native_outcome_read ON cloud_emr.cloud_theatre_outcomes FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_outcomes.hospital_id AND c.id=cloud_theatre_outcomes.case_id));
CREATE POLICY native_outcome_insert ON cloud_emr.cloud_theatre_outcomes FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_outcomes.hospital_id AND c.id=cloud_theatre_outcomes.case_id AND c."surgeonId"=actor_id AND c.status IN ('CHECKED_IN','IN_PROGRESS')));
CREATE POLICY native_op_note_read ON cloud_emr.operation_notes FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_case_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=operation_notes.hospital_id AND c.id=operation_notes.cloud_case_id));
CREATE POLICY native_op_note_insert ON cloud_emr.operation_notes FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_case_id IS NOT NULL AND "createdById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=operation_notes.hospital_id AND c.id=operation_notes.cloud_case_id AND c."surgeonId"=cloud_core.clinical_actor('DOCTOR') AND c.status='IN_PROGRESS'));
CREATE POLICY native_op_note_link ON cloud_emr.theater_cases FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='IN_PROGRESS' AND "surgeonId"=cloud_core.clinical_actor('DOCTOR') AND "operationNoteId" IS NULL AND cloud_booking_request IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='IN_PROGRESS' AND "surgeonId"=cloud_core.clinical_actor('DOCTOR') AND "operationNoteId" IS NOT NULL);
CREATE POLICY native_signout_update ON cloud_emr.theater_cases FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status IN ('CHECKED_IN','IN_PROGRESS') AND "circulatingNurseId"=cloud_core.clinical_actor('NURSE') AND "signOutConfirmedAt" IS NULL AND cloud_booking_request IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='RECOVERY' AND "circulatingNurseId"=cloud_core.clinical_actor('NURSE') AND "signOutConfirmedById"="circulatingNurseId" AND "signOutConfirmedAt" IS NOT NULL AND "signOutData" IS NOT NULL);
CREATE POLICY native_outcome_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action IN ('THEATRE_NATIVE_OUTCOME','THEATRE_NATIVE_SIGN_OUT') AND entity='TheaterCase' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.record_native_operative_outcome(p_case text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; a cloud_emr.anaesthesia_records%ROWTYPE; d jsonb:=p_data; outcome_value text; note_id text; n int;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR octet_length(d::text)>60000 OR NOT cloud_core.rehearsal_text(d,'notes',12000) THEN RAISE EXCEPTION 'Outcome and explicit notes required' USING ERRCODE='22023'; END IF;
 outcome_value:=d->>'outcome';
 IF outcome_value IS NULL OR outcome_value NOT IN ('PERFORMED','INTERRUPTED','NOT_PERFORMED') THEN RAISE EXCEPTION 'Invalid documented outcome' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND status IN ('CHECKED_IN','IN_PROGRESS') AND "signOutConfirmedAt" IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Case not eligible for outcome documentation' USING ERRCODE='23505'; END IF;
 SELECT * INTO a FROM cloud_emr.anaesthesia_records WHERE hospital_id=tenant AND "theaterCaseId"=c.id AND status='IN_PROGRESS' AND "anaesthesiaStartTime" IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Documented anaesthesia start required' USING ERRCODE='23505'; END IF;
 IF outcome_value='NOT_PERFORMED' THEN
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['outcome','notes']) THEN RAISE EXCEPTION 'No operative note for procedure not performed' USING ERRCODE='22023'; END IF;
 ELSE
  IF c.status<>'IN_PROGRESS' OR c."timeOutConfirmedAt" IS NULL THEN RAISE EXCEPTION 'Out-of-sequence procedure requires separately reviewed incident workflow' USING ERRCODE='23505'; END IF;
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['outcome','notes','preOpDiagnosis','postOpDiagnosis','procedure','findings','details','specimen','bloodLossMl']) OR EXISTS(SELECT 1 FROM unnest(ARRAY['preOpDiagnosis','postOpDiagnosis','procedure','findings','details','specimen']) k WHERE NOT cloud_core.rehearsal_text(d,k,12000)) OR (jsonb_typeof(d->'bloodLossMl') NOT IN ('number','null')) THEN RAISE EXCEPTION 'Complete operative note or explicit null blood loss required' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(d->'bloodLossMl')='number' AND (d->>'bloodLossMl')::numeric NOT BETWEEN 0 AND 1000000 THEN RAISE EXCEPTION 'Blood loss outside storage bounds' USING ERRCODE='22023'; END IF;
  note_id:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.operation_notes(hospital_id,id,cloud_case_id,cloud_outcome,"patientId","admissionId","encounterId",surgeon,anaesthetist,"periOperativeNurseId","preOpDiagnosis","postOpDiagnosis",procedure,"anaesthesiaType",findings,"procedureDetails","specimenSample","estimatedBloodLossMl","createdById","updatedAt")
  VALUES(tenant,note_id,c.id,outcome_value,c."patientId",c."admissionId",c."encounterId",doc,c."anaesthetistId",c."circulatingNurseId",d->>'preOpDiagnosis',d->>'postOpDiagnosis',d->>'procedure',array_to_string(a."anaesthesiaTechnique",', '),d->>'findings',d->>'details',d->>'specimen',(d->>'bloodLossMl')::double precision,doc,clock_timestamp() AT TIME ZONE 'UTC');
  UPDATE cloud_emr.theater_cases SET "operationNoteId"=note_id,"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status='IN_PROGRESS' AND "operationNoteId" IS NULL;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Operation note already linked' USING ERRCODE='23505'; END IF;
 END IF;
 INSERT INTO cloud_emr.cloud_theatre_outcomes(hospital_id,case_id,outcome,notes,actor_id) VALUES(tenant,c.id,outcome_value,d->>'notes',doc);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_NATIVE_OUTCOME','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'outcome',outcome_value,'operationNoteId',note_id,'clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.native_theatre_sign_out(p_case text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); nurse text:=cloud_core.clinical_actor('NURSE'); c cloud_emr.theater_cases%ROWTYPE; d jsonb:=p_data; outcome_value text; n int;
BEGIN
 IF nurse IS NULL OR NOT cloud_core.theatre_role(nurse,'CIRCULATING_NURSE') THEN RAISE EXCEPTION 'Configured circulating nurse required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(d,ARRAY['procedureRecorded','counts','specimens','equipment','recoveryConcerns','actualTransferConfirmed','notes']) OR d->'procedureRecorded' IS DISTINCT FROM 'true'::jsonb OR d->'actualTransferConfirmed' IS DISTINCT FROM 'true'::jsonb OR NOT cloud_core.rehearsal_text(d,'notes',4000) OR EXISTS(SELECT 1 FROM unnest(ARRAY['specimens','equipment','recoveryConcerns']) k WHERE NOT cloud_core.rehearsal_text(d,k,4000)) OR d->>'counts' IS NULL OR d->>'counts' NOT IN ('CORRECT','NOT_APPLICABLE','DISCREPANCY_ESCALATED') THEN RAISE EXCEPTION 'Explicit sign-out and actual transfer documentation required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "circulatingNurseId"=nurse AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT outcome INTO outcome_value FROM cloud_emr.cloud_theatre_outcomes WHERE hospital_id=tenant AND case_id=c.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Documented operative outcome required' USING ERRCODE='23505'; END IF;
 IF d->>'counts'='NOT_APPLICABLE' AND outcome_value<>'NOT_PERFORMED' THEN RAISE EXCEPTION 'Counts exception requires separately reviewed workflow' USING ERRCODE='22023'; END IF;
 IF outcome_value<>'NOT_PERFORMED' AND NOT EXISTS(SELECT 1 FROM cloud_emr.theater_cases t JOIN cloud_emr.operation_notes o ON o.hospital_id=t.hospital_id AND o.id=t."operationNoteId" AND o.cloud_case_id=t.id WHERE t.hospital_id=tenant AND t.id=c.id) THEN RAISE EXCEPTION 'Linked operative note required' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.theater_cases SET status='RECOVERY',"signOutData"=d,"signOutConfirmedById"=nurse,"signOutConfirmedAt"=clock_timestamp() AT TIME ZONE 'UTC',"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status IN ('CHECKED_IN','IN_PROGRESS') AND "signOutConfirmedAt" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Sign-out stage conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,nurse,'THEATRE_NATIVE_SIGN_OUT','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'status','RECOVERY','counts',d->>'counts','clinicalClearanceGranted',false,'dischargeEnabled',false);
END $$;
CREATE FUNCTION cloud_emr.read_native_operative_outcome(p_case text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); c cloud_emr.theater_cases%ROWTYPE; d jsonb; note jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 SELECT to_jsonb(o)-'hospital_id' INTO d FROM cloud_emr.cloud_theatre_outcomes o WHERE hospital_id=tenant AND case_id=c.id;
 SELECT to_jsonb(o)-'hospital_id' INTO note FROM cloud_emr.operation_notes o WHERE hospital_id=tenant AND id=c."operationNoteId" AND cloud_case_id=c.id;
 RETURN jsonb_build_object('caseId',c.id,'outcome',d,'operationNote',note,'status',c.status,'clinicalClearanceGranted',false);
END $$;
-- Ongoing anaesthesia documentation is not stopped by recorded theatre exit.
DROP POLICY intraop_observation_insert ON cloud_emr.anaesthesia_observations;
DROP POLICY intraop_event_insert ON cloud_emr.anaesthesia_events;
CREATE POLICY intraop_observation_insert ON cloud_emr.anaesthesia_observations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_observation_phase='INTRAOP' AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases c ON c.hospital_id=a.hospital_id AND c.id=a."theaterCaseId" WHERE a.hospital_id=anaesthesia_observations.hospital_id AND a.id=anaesthesia_observations."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND a.status='IN_PROGRESS' AND a."anaesthesiaStartTime" IS NOT NULL AND a."anaesthesiaEndTime" IS NULL AND c.status IN ('CHECKED_IN','IN_PROGRESS','RECOVERY')));
CREATE POLICY intraop_event_insert ON cloud_emr.anaesthesia_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases c ON c.hospital_id=a.hospital_id AND c.id=a."theaterCaseId" WHERE a.hospital_id=anaesthesia_events.hospital_id AND a.id=anaesthesia_events."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND a.status='IN_PROGRESS' AND a."anaesthesiaStartTime" IS NOT NULL AND a."anaesthesiaEndTime" IS NULL AND c.status IN ('CHECKED_IN','IN_PROGRESS','RECOVERY')));
CREATE OR REPLACE FUNCTION cloud_core.active_anaesthesia_record(p_case text) RETURNS cloud_emr.anaesthesia_records LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; a cloud_emr.anaesthesia_records%ROWTYPE;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "anaesthetistId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT r.* INTO a FROM cloud_emr.anaesthesia_records r JOIN cloud_emr.theater_cases t ON t.hospital_id=r.hospital_id AND t.id=r."theaterCaseId" WHERE r.hospital_id=tenant AND t.id=p_case AND t."anaesthetistId"=doc AND r."anaesthetistId"=doc AND t.status IN ('CHECKED_IN','IN_PROGRESS','RECOVERY') AND r.status='IN_PROGRESS' AND r."anaesthesiaStartTime" IS NOT NULL AND r."anaesthesiaEndTime" IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active anaesthesia documentation required' USING ERRCODE='23505'; END IF;
 RETURN a;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_native_operative_outcome(text,jsonb),cloud_emr.native_theatre_sign_out(text,jsonb),cloud_emr.read_native_operative_outcome(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_native_operative_outcome(text,jsonb),cloud_emr.native_theatre_sign_out(text,jsonb),cloud_emr.read_native_operative_outcome(text) TO zak_cloud_runtime;
COMMIT;
