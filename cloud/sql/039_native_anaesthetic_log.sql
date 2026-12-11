-- Native anaesthetic observations and events; documentation is not consent-dependent.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.anaesthesia_observations DROP CONSTRAINT anaesthesia_observations_cloud_observation_phase_check;
ALTER TABLE cloud_emr.anaesthesia_observations ADD CHECK(cloud_observation_phase IS NULL OR cloud_observation_phase IN ('PREOP','INTRAOP'));
ALTER TABLE cloud_emr.anaesthesia_events ADD COLUMN cloud_request_id uuid;
CREATE UNIQUE INDEX cloud_anaesthetic_event_request ON cloud_emr.anaesthesia_events(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY intraop_observation_read ON cloud_emr.anaesthesia_observations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_observation_phase='INTRAOP' AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=anaesthesia_observations.hospital_id AND a.id=anaesthesia_observations."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY intraop_event_read ON cloud_emr.anaesthesia_events FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=anaesthesia_events.hospital_id AND a.id=anaesthesia_events."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY intraop_observation_insert ON cloud_emr.anaesthesia_observations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_observation_phase='INTRAOP' AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases c ON c.hospital_id=a.hospital_id AND c.id=a."theaterCaseId" WHERE a.hospital_id=anaesthesia_observations.hospital_id AND a.id=anaesthesia_observations."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND a.status='IN_PROGRESS' AND a."anaesthesiaStartTime" IS NOT NULL AND a."anaesthesiaEndTime" IS NULL AND c.status IN ('CHECKED_IN','IN_PROGRESS')));
CREATE POLICY intraop_event_insert ON cloud_emr.anaesthesia_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases c ON c.hospital_id=a.hospital_id AND c.id=a."theaterCaseId" WHERE a.hospital_id=anaesthesia_events.hospital_id AND a.id=anaesthesia_events."anaesthesiaRecordId" AND a."anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND a.status='IN_PROGRESS' AND a."anaesthesiaStartTime" IS NOT NULL AND a."anaesthesiaEndTime" IS NULL AND c.status IN ('CHECKED_IN','IN_PROGRESS')));
CREATE POLICY intraop_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('THEATRE_INTRAOP_OBSERVATION','THEATRE_ANAESTHETIC_EVENT') AND entity='TheaterCase' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_core.active_anaesthesia_record(p_case text) RETURNS cloud_emr.anaesthesia_records LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; a cloud_emr.anaesthesia_records%ROWTYPE;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "anaesthetistId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT r.* INTO a FROM cloud_emr.anaesthesia_records r JOIN cloud_emr.theater_cases t ON t.hospital_id=r.hospital_id AND t.id=r."theaterCaseId" WHERE r.hospital_id=tenant AND t.id=p_case AND t."anaesthetistId"=doc AND r."anaesthetistId"=doc AND t.status IN ('CHECKED_IN','IN_PROGRESS') AND r.status='IN_PROGRESS' AND r."anaesthesiaStartTime" IS NOT NULL AND r."anaesthesiaEndTime" IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active anaesthesia documentation required' USING ERRCODE='23505'; END IF;
 RETURN a;
END $$;
REVOKE ALL ON FUNCTION cloud_core.active_anaesthesia_record(text) FROM PUBLIC;
CREATE FUNCTION cloud_emr.record_intraop_observation(p_case text,p_data jsonb,p_at timestamptz,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE a cloud_emr.anaesthesia_records%ROWTYPE; k text; n numeric; oid text:=gen_random_uuid()::text;
BEGIN
 IF p_request IS NULL OR p_at IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>10000 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) j WHERE j NOT IN ('systolic','diastolic','map','pulse','spo2','etco2','respiratoryRate','temperature','fio2','notes')) OR NOT cloud_core.rehearsal_text(p_data,'notes',4000) THEN RAISE EXCEPTION 'Invalid observation fields' USING ERRCODE='22023'; END IF;
 IF NOT (p_data ?| ARRAY['systolic','diastolic','map','pulse','spo2','etco2','respiratoryRate','temperature','fio2']) THEN RAISE EXCEPTION 'At least one observed measurement required' USING ERRCODE='22023'; END IF;
 FOR k IN SELECT key FROM jsonb_each(p_data) WHERE key<>'notes' LOOP
  IF jsonb_typeof(p_data->k)<>'number' THEN RAISE EXCEPTION 'Numeric measurement required' USING ERRCODE='22023'; END IF;
  n:=(p_data->>k)::numeric;
  IF (k IN ('systolic','diastolic','map','pulse','respiratoryRate') AND n<>trunc(n)) OR n<0 OR (k IN ('systolic','diastolic','map','pulse') AND n>1000) OR (k='respiratoryRate' AND n>1000) OR (k IN ('spo2','fio2') AND n>100) OR (k='etco2' AND n>1000) OR (k='temperature' AND (n>99.9 OR n<>round(n,1))) THEN RAISE EXCEPTION 'Measurement outside storage bounds' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF (p_data ? 'systolic') AND (p_data ? 'diastolic') AND (p_data->>'diastolic')::numeric>(p_data->>'systolic')::numeric THEN RAISE EXCEPTION 'Inconsistent blood pressure entry' USING ERRCODE='22023'; END IF;
 a:=cloud_core.active_anaesthesia_record(p_case);
 IF NOT isfinite(p_at) OR p_at<a."anaesthesiaStartTime" AT TIME ZONE 'UTC' OR p_at>clock_timestamp() THEN RAISE EXCEPTION 'Observation timestamp outside recorded anaesthesia interval' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.anaesthesia_observations(hospital_id,id,"anaesthesiaRecordId","recordedById","observationTime","systolicBp","diastolicBp","meanArterialPressure","pulseBpm",spo2,etco2,"respiratoryRate","temperatureC","fio2Percent",notes,cloud_observation_phase,cloud_request_id)
 VALUES(a.hospital_id,oid,a.id,a."anaesthetistId",p_at AT TIME ZONE 'UTC',(p_data->>'systolic')::int,(p_data->>'diastolic')::int,(p_data->>'map')::int,(p_data->>'pulse')::int,(p_data->>'spo2')::double precision,(p_data->>'etco2')::double precision,(p_data->>'respiratoryRate')::int,(p_data->>'temperature')::numeric,(p_data->>'fio2')::double precision,p_data->>'notes','INTRAOP',p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(a.hospital_id,gen_random_uuid()::text,a."anaesthetistId",'THEATRE_INTRAOP_OBSERVATION','TheaterCase',p_case);
 RETURN jsonb_build_object('id',oid,'caseId',p_case,'phase','INTRAOP','clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.record_native_anaesthetic_event(p_case text,p_data jsonb,p_at timestamptz,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE a cloud_emr.anaesthesia_records%ROWTYPE; eid text:=gen_random_uuid()::text;
BEGIN
 IF p_request IS NULL OR p_at IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text)>10000 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) j WHERE j NOT IN ('type','description','doseOrVolume')) OR NOT cloud_core.rehearsal_text(p_data,'type',100) OR NOT cloud_core.rehearsal_text(p_data,'description',4000) OR (p_data ? 'doseOrVolume' AND NOT cloud_core.rehearsal_text(p_data,'doseOrVolume',250)) THEN RAISE EXCEPTION 'Invalid event documentation' USING ERRCODE='22023'; END IF;
 a:=cloud_core.active_anaesthesia_record(p_case);
 IF NOT isfinite(p_at) OR p_at<a."anaesthesiaStartTime" AT TIME ZONE 'UTC' OR p_at>clock_timestamp() THEN RAISE EXCEPTION 'Event timestamp outside recorded anaesthesia interval' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.anaesthesia_events(hospital_id,id,"anaesthesiaRecordId","recordedById","eventTime",type,description,"doseOrVolume",cloud_request_id)
 VALUES(a.hospital_id,eid,a.id,a."anaesthetistId",p_at AT TIME ZONE 'UTC',p_data->>'type',p_data->>'description',p_data->>'doseOrVolume',p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(a.hospital_id,gen_random_uuid()::text,a."anaesthetistId",'THEATRE_ANAESTHETIC_EVENT','TheaterCase',p_case);
 RETURN jsonb_build_object('id',eid,'caseId',p_case,'clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.read_native_anaesthetic_log(p_case text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); aid text; observations jsonb; events jsonb;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 SELECT a.id INTO aid FROM cloud_emr.anaesthesia_records a JOIN cloud_emr.theater_cases c ON c.hospital_id=a.hospital_id AND c.id=a."theaterCaseId" WHERE a.hospital_id=tenant AND c.id=p_case AND c."anaesthetistId"=doc AND a."anaesthetistId"=doc AND c.cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned record not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(o)-'hospital_id'-'cloud_request_id' ORDER BY "observationTime",id),'[]'::jsonb) INTO observations FROM cloud_emr.anaesthesia_observations o WHERE hospital_id=tenant AND "anaesthesiaRecordId"=aid AND cloud_observation_phase='INTRAOP';
 SELECT coalesce(jsonb_agg(to_jsonb(e)-'hospital_id'-'cloud_request_id' ORDER BY "eventTime",id),'[]'::jsonb) INTO events FROM cloud_emr.anaesthesia_events e WHERE hospital_id=tenant AND "anaesthesiaRecordId"=aid AND cloud_request_id IS NOT NULL;
 RETURN jsonb_build_object('caseId',p_case,'observations',observations,'events',events,'clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_intraop_observation(text,jsonb,timestamptz,uuid),cloud_emr.record_native_anaesthetic_event(text,jsonb,timestamptz,uuid),cloud_emr.read_native_anaesthetic_log(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_intraop_observation(text,jsonb,timestamptz,uuid),cloud_emr.record_native_anaesthetic_event(text,jsonb,timestamptz,uuid),cloud_emr.read_native_anaesthetic_log(text) TO zak_cloud_runtime;
COMMIT;
