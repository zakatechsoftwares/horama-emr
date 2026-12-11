-- Candidate recovery documentation, postoperative orders and ward handover.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_theatre_recovery(
 hospital_id uuid NOT NULL,case_id text NOT NULL,stage text NOT NULL CHECK(stage IN ('ANAESTHESIA_END','COUNT_RECONCILIATION','PLAN','MEDICATION_ORDER','HANDOVER')),payload jsonb NOT NULL,actor_id text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,case_id,stage), FOREIGN KEY(hospital_id,case_id) REFERENCES cloud_emr.theater_cases(hospital_id,id) ON DELETE RESTRICT, FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_theatre_recovery ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_theatre_recovery FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_theatre_recovery FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY recovery_ward_case_read ON cloud_emr.theater_cases FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_booking_request IS NOT NULL AND status IN ('RECOVERY','COMPLETED') AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=theater_cases.hospital_id AND a.id=theater_cases."admissionId" AND cloud_core.assigned_ward(a."wardId")));
CREATE POLICY recovery_read ON cloud_emr.cloud_theatre_recovery FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_recovery.hospital_id AND c.id=cloud_theatre_recovery.case_id));
CREATE POLICY recovery_insert ON cloud_emr.cloud_theatre_recovery FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_recovery.hospital_id AND c.id=cloud_theatre_recovery.case_id AND c.status='RECOVERY' AND ((stage='ANAESTHESIA_END' AND c."anaesthetistId"=actor_id) OR (stage IN ('PLAN','MEDICATION_ORDER','COUNT_RECONCILIATION') AND c."surgeonId"=actor_id) OR (stage='HANDOVER' AND cloud_core.clinical_actor('NURSE')=actor_id AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=c.hospital_id AND a.id=c."admissionId" AND cloud_core.assigned_ward(a."wardId"))))));
CREATE POLICY recovery_anaesthesia_end ON cloud_emr.anaesthesia_records FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND status='IN_PROGRESS' AND "anaesthesiaEndTime" IS NULL AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=anaesthesia_records.hospital_id AND c.id=anaesthesia_records."theaterCaseId" AND c.status='RECOVERY')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND "anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND status='COMPLETED' AND "anaesthesiaEndTime" IS NOT NULL);
CREATE POLICY recovery_case_complete ON cloud_emr.theater_cases FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='RECOVERY' AND "surgeonId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='COMPLETED' AND "surgeonId"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY recovery_slot_delete ON cloud_emr.cloud_theatre_slots FOR DELETE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_slots.hospital_id AND c.id=cloud_theatre_slots.case_id AND c.status='COMPLETED' AND c."surgeonId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY recovery_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action IN ('THEATRE_RECOVERY_DOCUMENTED','THEATRE_CASE_COMPLETED') AND entity='TheaterCase' AND "entityId" IS NOT NULL);
CREATE OR REPLACE FUNCTION cloud_core.sync_theatre_hold() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 IF NEW.cloud_booking_request IS NOT NULL AND NEW."admissionId" IS NOT NULL THEN
  IF TG_OP='INSERT' AND NEW.status='SCHEDULED' THEN
   INSERT INTO cloud_core.theatre_admission_holds(hospital_id,case_id,admission_id) VALUES(NEW.hospital_id,NEW.id,NEW."admissionId");
  ELSIF TG_OP='UPDATE' AND ((NEW.status='CANCELLED' AND OLD.status IN ('SCHEDULED','CHECKED_IN')) OR (NEW.status='COMPLETED' AND OLD.status='RECOVERY')) THEN
   DELETE FROM cloud_core.theatre_admission_holds WHERE hospital_id=NEW.hospital_id AND case_id=NEW.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Missing theatre hold' USING ERRCODE='23505'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION cloud_emr.record_theatre_recovery(p_case text,p_stage text,p_data jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); c cloud_emr.theater_cases%ROWTYPE; d jsonb:=p_data; plan jsonb; n int; r jsonb; ward_id text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 IF p_stage IS NULL OR p_stage NOT IN ('ANAESTHESIA_END','COUNT_RECONCILIATION','PLAN','MEDICATION_ORDER','HANDOVER') OR jsonb_typeof(d) IS DISTINCT FROM 'object' OR octet_length(d::text)>50000 THEN RAISE EXCEPTION 'Invalid recovery documentation' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND status='RECOVERY';
 IF NOT FOUND THEN RAISE EXCEPTION 'Recovery stage required' USING ERRCODE='23505'; END IF;
 IF p_stage='ANAESTHESIA_END' THEN
  IF actor IS DISTINCT FROM c."anaesthetistId" OR NOT cloud_core.theatre_role(actor,'ANAESTHETIST') THEN RAISE EXCEPTION 'Assigned anaesthetist required' USING ERRCODE='42501'; END IF;
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['actualEndConfirmed','condition','instructions']) OR d->'actualEndConfirmed' IS DISTINCT FROM 'true'::jsonb OR NOT cloud_core.rehearsal_text(d,'condition',4000) OR NOT cloud_core.rehearsal_text(d,'instructions',12000) THEN RAISE EXCEPTION 'Actual end and recovery assessment required' USING ERRCODE='22023'; END IF;
  UPDATE cloud_emr.anaesthesia_records SET status='COMPLETED',"anaesthesiaEndTime"=clock_timestamp() AT TIME ZONE 'UTC',"postOpInstructions"=d->>'instructions',"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND "theaterCaseId"=c.id AND "anaesthetistId"=actor AND status='IN_PROGRESS' AND "anaesthesiaEndTime" IS NULL;
  GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Anaesthesia completion conflict' USING ERRCODE='23505'; END IF;
 ELSIF p_stage='HANDOVER' THEN
  IF cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Receiving ward nurse required' USING ERRCODE='42501'; END IF;
  SELECT a."wardId" INTO ward_id FROM cloud_emr.admissions a WHERE a.hospital_id=tenant AND a.id=c."admissionId" AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL AND cloud_core.assigned_ward(a."wardId");
  IF NOT FOUND THEN RAISE EXCEPTION 'Assigned receiving ward required' USING ERRCODE='42501'; END IF;
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['actualHandoverConfirmed','condition','notes']) OR d->'actualHandoverConfirmed' IS DISTINCT FROM 'true'::jsonb OR NOT cloud_core.rehearsal_text(d,'condition',4000) OR NOT cloud_core.rehearsal_text(d,'notes',12000) THEN RAISE EXCEPTION 'Actual handover documentation required' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_recovery WHERE hospital_id=tenant AND case_id=c.id AND stage='ANAESTHESIA_END') OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_recovery WHERE hospital_id=tenant AND case_id=c.id AND stage='PLAN') THEN RAISE EXCEPTION 'Anaesthesia end and postoperative plan required' USING ERRCODE='23505'; END IF;
  d:=d||jsonb_build_object('wardId',ward_id);
 ELSE
  IF actor IS DISTINCT FROM c."surgeonId" OR NOT cloud_core.theatre_role(actor,'SURGEON') THEN RAISE EXCEPTION 'Assigned surgeon required' USING ERRCODE='42501'; END IF;
  IF p_stage='PLAN' THEN
   IF NOT cloud_core.rehearsal_keys(d,ARRAY['monitoring','analgesiaPlan','fluidsAndDiet','woundCare','followUp','medicationOrdersRequired']) OR EXISTS(SELECT 1 FROM unnest(ARRAY['monitoring','analgesiaPlan','fluidsAndDiet','woundCare','followUp']) k WHERE NOT cloud_core.rehearsal_text(d,k,4000)) OR jsonb_typeof(d->'medicationOrdersRequired') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Complete postoperative plan required' USING ERRCODE='22023'; END IF;
  ELSIF p_stage='COUNT_RECONCILIATION' THEN
   IF c."signOutData"->>'counts' IS DISTINCT FROM 'DISCREPANCY_ESCALATED' OR NOT cloud_core.rehearsal_keys(d,ARRAY['resolutionConfirmed','notes']) OR d->'resolutionConfirmed' IS DISTINCT FROM 'true'::jsonb OR NOT cloud_core.rehearsal_text(d,'notes',12000) THEN RAISE EXCEPTION 'Explicit count discrepancy resolution required' USING ERRCODE='22023'; END IF;
  ELSE
   IF NOT cloud_core.rehearsal_keys(d,ARRAY['encounterId','lines']) OR NOT cloud_core.rehearsal_text(d,'encounterId',128) OR jsonb_typeof(d->'lines') IS DISTINCT FROM 'array' OR p_request IS NULL THEN RAISE EXCEPTION 'Ward round and explicit medication lines required' USING ERRCODE='22023'; END IF;
   SELECT payload INTO plan FROM cloud_emr.cloud_theatre_recovery WHERE hospital_id=tenant AND case_id=c.id AND stage='PLAN';
   IF plan->'medicationOrdersRequired' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'Document medication plan first' USING ERRCODE='23505'; END IF;
   IF NOT EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=tenant AND e.id=d->>'encounterId' AND e.id<>c."encounterId" AND e."admissionId"=c."admissionId" AND e."patientId"=c."patientId" AND e."doctorId"=actor AND e.cloud_round_request_id IS NOT NULL AND e.type='INPATIENT' AND e.status='LOCKED' AND e."createdAt">=c."signOutConfirmedAt") THEN RAISE EXCEPTION 'New same-admission postoperative ward round required' USING ERRCODE='23505'; END IF;
   r:=cloud_emr.prescribe_inpatient(d->>'encounterId',d->'lines',p_request);
   d:=jsonb_build_object('encounterId',d->>'encounterId','prescriptionId',r->>'id','invoiceId',r->>'invoiceId','released',true);
  END IF;
 END IF;
 INSERT INTO cloud_emr.cloud_theatre_recovery(hospital_id,case_id,stage,payload,actor_id) VALUES(tenant,c.id,p_stage,d,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'THEATRE_RECOVERY_DOCUMENTED','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'stage',p_stage,'payload',d,'clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.complete_native_theatre(p_case text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; plan jsonb; n int;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit administrative completion confirmation required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':theatre-schedule',0));
 SELECT payload INTO plan FROM cloud_emr.cloud_theatre_recovery WHERE hospital_id=tenant AND case_id=c.id AND stage='PLAN';
 IF plan IS NULL OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_recovery WHERE hospital_id=tenant AND case_id=c.id AND stage='HANDOVER') OR NOT EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records WHERE hospital_id=tenant AND "theaterCaseId"=c.id AND status='COMPLETED' AND "anaesthesiaEndTime" IS NOT NULL) OR (plan->'medicationOrdersRequired'='true'::jsonb AND NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_recovery WHERE hospital_id=tenant AND case_id=c.id AND stage='MEDICATION_ORDER')) OR (c."signOutData"->>'counts'='DISCREPANCY_ESCALATED' AND NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_recovery WHERE hospital_id=tenant AND case_id=c.id AND stage='COUNT_RECONCILIATION')) THEN RAISE EXCEPTION 'Reconcile recovery documentation first' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.theater_cases SET status='COMPLETED',"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status='RECOVERY' AND "signOutConfirmedAt" IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Completion conflict' USING ERRCODE='23505'; END IF;
 DELETE FROM cloud_emr.cloud_theatre_slots WHERE hospital_id=tenant AND case_id=c.id;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>5 THEN RAISE EXCEPTION 'Resource reconciliation conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_CASE_COMPLETED','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'status','COMPLETED','releasedSlots',n,'clinicalClearanceGranted',false,'paymentRequiredForCompletion',false);
END $$;
CREATE FUNCTION cloud_emr.read_native_recovery(p_case text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); c cloud_emr.theater_cases%ROWTYPE; r jsonb;
BEGIN
 IF coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id' ORDER BY recorded_at),'[]'::jsonb) INTO r FROM cloud_emr.cloud_theatre_recovery x WHERE hospital_id=tenant AND case_id=c.id;
 RETURN jsonb_build_object('caseId',c.id,'status',c.status,'records',r,'clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_theatre_recovery(text,text,jsonb,uuid),cloud_emr.complete_native_theatre(text,boolean),cloud_emr.read_native_recovery(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_theatre_recovery(text,text,jsonb,uuid),cloud_emr.complete_native_theatre(text,boolean),cloud_emr.read_native_recovery(text) TO zak_cloud_runtime;
COMMIT;
