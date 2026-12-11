-- Phases 31–35: isolated documentation rehearsal, never clinical clearance or actual charges.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_theatre_rehearsal (
 hospital_id uuid NOT NULL, case_id text NOT NULL, seq bigint GENERATED ALWAYS AS IDENTITY, request_id uuid NOT NULL, stage text NOT NULL CHECK(stage IN ('SIGN_IN','ANAESTHESIA_START','TIME_OUT','OBSERVATION','EVENT','OPERATION_NOTE','SIGN_OUT','RECOVERY','QUOTE')),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'), actor_id text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,case_id,seq), UNIQUE(hospital_id,request_id),
 FOREIGN KEY(hospital_id,case_id) REFERENCES cloud_emr.theater_cases(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX cloud_rehearsal_single_stage ON cloud_emr.cloud_theatre_rehearsal(hospital_id,case_id,stage) WHERE stage NOT IN ('OBSERVATION','EVENT');
ALTER TABLE cloud_emr.cloud_theatre_rehearsal ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_theatre_rehearsal FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_theatre_rehearsal FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY rehearsal_read ON cloud_emr.cloud_theatre_rehearsal FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_rehearsal.hospital_id AND c.id=cloud_theatre_rehearsal.case_id AND (c."surgeonId"=cloud_core.clinical_actor('DOCTOR') OR c."anaesthetistId"=cloud_core.clinical_actor('DOCTOR') OR c."circulatingNurseId"=cloud_core.clinical_actor('NURSE') OR c."scrubNurseId"=cloud_core.clinical_actor('NURSE'))));
CREATE POLICY rehearsal_insert ON cloud_emr.cloud_theatre_rehearsal FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_rehearsal.hospital_id AND c.id=cloud_theatre_rehearsal.case_id AND c.status='SCHEDULED' AND ((stage IN ('SIGN_IN','OPERATION_NOTE','QUOTE') AND c."surgeonId"=actor_id) OR (stage IN ('ANAESTHESIA_START','OBSERVATION','EVENT','RECOVERY') AND c."anaesthetistId"=actor_id) OR (stage IN ('TIME_OUT','SIGN_OUT') AND c."circulatingNurseId"=actor_id))));
-- Consent visibility to assigned team only, for the current case; no runtime table grants.
CREATE POLICY rehearsal_consent_read ON cloud_emr.procedure_consents FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_case_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=procedure_consents.hospital_id AND c.id=procedure_consents.cloud_case_id AND (c."anaesthetistId"=cloud_core.clinical_actor('DOCTOR') OR c."circulatingNurseId"=cloud_core.clinical_actor('NURSE'))));
CREATE POLICY rehearsal_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action='THEATRE_REHEARSAL_RECORDED' AND entity='TheaterCase' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_core.rehearsal_text(p jsonb,k text,m integer) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_typeof(p->k)='string' AND length(trim(p->>k)) BETWEEN 1 AND m,false)
$$;
CREATE FUNCTION cloud_core.rehearsal_keys(p jsonb,keys text[]) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_typeof(p)='object' AND (SELECT count(*) FROM jsonb_object_keys(p))=cardinality(keys) AND p ?& keys,false)
$$;
CREATE FUNCTION cloud_core.rehearsal_checks(p jsonb,n integer) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN jsonb_typeof(p)='array' THEN jsonb_array_length(p)=n AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p) a WHERE a<>'true'::jsonb) ELSE false END
$$;
REVOKE ALL ON FUNCTION cloud_core.rehearsal_text(jsonb,text,integer),cloud_core.rehearsal_keys(jsonb,text[]),cloud_core.rehearsal_checks(jsonb,integer) FROM PUBLIC;
CREATE FUNCTION cloud_emr.record_theatre_rehearsal(p_case text,p_stage text,p_data jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); c cloud_emr.theater_cases%ROWTYPE; prior text; required_stage text; d jsonb:=p_data; fee numeric; label text; last_seq bigint; a_role text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_stage IS NULL OR p_stage NOT IN ('SIGN_IN','ANAESTHESIA_START','TIME_OUT','OBSERVATION','EVENT','OPERATION_NOTE','SIGN_OUT','RECOVERY','QUOTE') OR p_data IS NULL OR jsonb_typeof(p_data)<>'object' OR octet_length(p_data::text)>50000 THEN RAISE EXCEPTION 'Invalid rehearsal input' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND cloud_booking_request IS NOT NULL AND status='SCHEDULED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned scheduled case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND cloud_booking_request IS NOT NULL AND status='SCHEDULED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Case changed' USING ERRCODE='23505'; END IF;
 IF p_stage IN ('SIGN_IN','OPERATION_NOTE','QUOTE') THEN a_role:='SURGEON'; IF actor<>c."surgeonId" THEN RAISE EXCEPTION 'Assigned surgeon required' USING ERRCODE='42501'; END IF;
 ELSIF p_stage IN ('ANAESTHESIA_START','OBSERVATION','EVENT','RECOVERY') THEN a_role:='ANAESTHETIST'; IF actor IS DISTINCT FROM c."anaesthetistId" THEN RAISE EXCEPTION 'Assigned anaesthetist required' USING ERRCODE='42501'; END IF;
 ELSE a_role:='CIRCULATING_NURSE'; IF actor IS DISTINCT FROM c."circulatingNurseId" THEN RAISE EXCEPTION 'Assigned circulating nurse required' USING ERRCODE='42501'; END IF; END IF;
 IF NOT cloud_core.theatre_role(actor,a_role) THEN RAISE EXCEPTION 'Configured role required' USING ERRCODE='42501'; END IF;
 SELECT e.decision INTO prior FROM cloud_emr.procedure_consents p JOIN cloud_emr.cloud_consent_events e ON e.hospital_id=p.hospital_id AND e.consent_id=p.id WHERE p.hospital_id=tenant AND p.cloud_case_id=c.id ORDER BY e.seq DESC LIMIT 1;
 IF prior IS DISTINCT FROM 'PAPER_VERIFIED' THEN RAISE EXCEPTION 'Current paper consent attestation required for rehearsal' USING ERRCODE='23505'; END IF;
 IF p_stage='SIGN_IN' THEN
  IF NOT EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=tenant AND a.id=c."admissionId" AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL) OR NOT EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=tenant AND a."theaterCaseId"=c.id AND a.status='PREOP' AND a.cloud_preop_assessed_at IS NOT NULL) THEN RAISE EXCEPTION 'Active admission and preop record required' USING ERRCODE='23505'; END IF;
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['checked','notes']) OR NOT cloud_core.rehearsal_checks(d->'checked',6) OR NOT cloud_core.rehearsal_text(d,'notes',4000) THEN RAISE EXCEPTION 'Complete six legacy sign-in items and notes required' USING ERRCODE='22023'; END IF;
 ELSIF p_stage='ANAESTHESIA_START' THEN
  required_stage:='SIGN_IN';
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['technique','monitors','airway','notes']) OR NOT cloud_core.rehearsal_text(d,'technique',250) OR NOT cloud_core.rehearsal_text(d,'monitors',500) OR NOT cloud_core.rehearsal_text(d,'airway',500) OR NOT cloud_core.rehearsal_text(d,'notes',4000) THEN RAISE EXCEPTION 'Anaesthesia documentation required' USING ERRCODE='22023'; END IF;
 ELSIF p_stage='TIME_OUT' THEN
  required_stage:='ANAESTHESIA_START';
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['checked','notes']) OR NOT cloud_core.rehearsal_checks(d->'checked',5) OR NOT cloud_core.rehearsal_text(d,'notes',4000) THEN RAISE EXCEPTION 'Complete five legacy time-out items and notes required' USING ERRCODE='22023'; END IF;
 ELSIF p_stage IN ('OBSERVATION','EVENT') THEN
  required_stage:='ANAESTHESIA_START';
  IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_rehearsal WHERE hospital_id=tenant AND case_id=c.id AND stage='SIGN_OUT') THEN RAISE EXCEPTION 'Intraoperative rehearsal closed' USING ERRCODE='23505'; END IF;
  IF p_stage='OBSERVATION' THEN
   IF NOT cloud_core.rehearsal_keys(d,ARRAY['systolic','diastolic','pulse','spo2','respiratoryRate','temperature','notes']) OR NOT cloud_core.rehearsal_text(d,'notes',4000) OR EXISTS(SELECT 1 FROM jsonb_each(d) j WHERE j.key<>'notes' AND jsonb_typeof(j.value)<>'number') THEN RAISE EXCEPTION 'Numeric observations required' USING ERRCODE='22023'; END IF;
   IF (d->>'systolic')::numeric NOT BETWEEN 0 AND 350 OR (d->>'diastolic')::numeric NOT BETWEEN 0 AND 300 OR (d->>'diastolic')::numeric>(d->>'systolic')::numeric OR (d->>'pulse')::numeric NOT BETWEEN 0 AND 350 OR (d->>'spo2')::numeric NOT BETWEEN 0 AND 100 OR (d->>'respiratoryRate')::numeric NOT BETWEEN 0 AND 150 OR (d->>'temperature')::numeric NOT BETWEEN 15 AND 50 THEN RAISE EXCEPTION 'Observation outside input bounds' USING ERRCODE='22023'; END IF;
  ELSE
   IF NOT cloud_core.rehearsal_keys(d,ARRAY['type','description','doseOrVolume']) OR NOT cloud_core.rehearsal_text(d,'type',100) OR NOT cloud_core.rehearsal_text(d,'description',4000) OR NOT cloud_core.rehearsal_text(d,'doseOrVolume',250) THEN RAISE EXCEPTION 'Event documentation required' USING ERRCODE='22023'; END IF;
  END IF;
 ELSIF p_stage='OPERATION_NOTE' THEN
  required_stage:='TIME_OUT';
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['preOpDiagnosis','postOpDiagnosis','procedure','findings','details','specimen','bloodLossMl']) OR EXISTS(SELECT 1 FROM unnest(ARRAY['preOpDiagnosis','postOpDiagnosis','procedure','findings','details','specimen']) k WHERE NOT cloud_core.rehearsal_text(d,k,12000)) OR jsonb_typeof(d->'bloodLossMl') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Complete operative note required' USING ERRCODE='22023'; END IF;
  IF (d->>'bloodLossMl')::numeric NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid documented blood loss' USING ERRCODE='22023'; END IF;
 ELSIF p_stage='SIGN_OUT' THEN
  required_stage:='OPERATION_NOTE';
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['checked','notes']) OR NOT cloud_core.rehearsal_checks(d->'checked',5) OR NOT cloud_core.rehearsal_text(d,'notes',4000) THEN RAISE EXCEPTION 'Complete five legacy sign-out items and notes required' USING ERRCODE='22023'; END IF;
 ELSIF p_stage='RECOVERY' THEN
  required_stage:='SIGN_OUT';
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['condition','instructions','handover','destination']) OR EXISTS(SELECT 1 FROM unnest(ARRAY['condition','instructions','handover','destination']) k WHERE NOT cloud_core.rehearsal_text(d,k,12000)) THEN RAISE EXCEPTION 'Recovery documentation required' USING ERRCODE='22023'; END IF;
 ELSE
  required_stage:='RECOVERY';
  IF NOT cloud_core.rehearsal_keys(d,ARRAY['notes']) OR NOT cloud_core.rehearsal_text(d,'notes',4000) THEN RAISE EXCEPTION 'Quote notes required' USING ERRCODE='22023'; END IF;
  SELECT price,name INTO fee,label FROM cloud_emr.services WHERE hospital_id=tenant AND id=c.cloud_planned_service_id AND category='SURGICAL_PROCEDURE' AND "isActive";
  IF NOT FOUND OR fee IS NULL OR fee<0 THEN RAISE EXCEPTION 'Active catalog fee required' USING ERRCODE='22023'; END IF;
  d:=d||jsonb_build_object('serviceId',c.cloud_planned_service_id,'serviceName',label,'amount',fee::numeric(12,2)::text,'invoiceCreated',false,'paymentRecorded',false);
 END IF;
 IF required_stage IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_rehearsal WHERE hospital_id=tenant AND case_id=c.id AND stage=required_stage) THEN RAISE EXCEPTION 'Prior rehearsal stage required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_theatre_rehearsal(hospital_id,case_id,request_id,stage,payload,actor_id) VALUES(tenant,c.id,p_request,p_stage,d,actor) RETURNING seq INTO last_seq;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'THEATRE_REHEARSAL_RECORDED','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'stage',p_stage,'sequence',last_seq,'payload',d,'rehearsalOnly',true,'clinicalClearanceGranted',false,'caseStatus',c.status);
END $$;
CREATE FUNCTION cloud_emr.read_theatre_rehearsal(p_case text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); c cloud_emr.theater_cases%ROWTYPE; records jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(r)-'hospital_id'-'request_id' ORDER BY seq),'[]'::jsonb) INTO records FROM cloud_emr.cloud_theatre_rehearsal r WHERE hospital_id=tenant AND case_id=c.id;
 RETURN jsonb_build_object('caseId',c.id,'records',records,'rehearsalOnly',true,'clinicalClearanceGranted',false,'caseStatus',c.status);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_theatre_rehearsal(text,text,jsonb,uuid),cloud_emr.read_theatre_rehearsal(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_theatre_rehearsal(text,text,jsonb,uuid),cloud_emr.read_theatre_rehearsal(text) TO zak_cloud_runtime;
COMMIT;
