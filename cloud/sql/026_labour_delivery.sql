-- Candidate actual-schema labour and delivery documentation; not a live partograph or alert engine.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.maternity_wards(hospital_id uuid NOT NULL,ward_id text NOT NULL,PRIMARY KEY(hospital_id,ward_id),FOREIGN KEY(hospital_id,ward_id) REFERENCES cloud_emr.wards(hospital_id,id) ON DELETE RESTRICT);
ALTER TABLE cloud_core.maternity_wards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.maternity_wards FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.maternity_wards FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY maternity_ward_read ON cloud_core.maternity_wards FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR cloud_core.assigned_ward(ward_id)));
ALTER TABLE cloud_emr.labour_records ADD COLUMN cloud_ward_id text, ADD COLUMN cloud_fetus_count int CHECK(cloud_fetus_count BETWEEN 1 AND 20);
ALTER TABLE cloud_emr.labour_records ADD FOREIGN KEY(hospital_id,"admissionId","patientId") REFERENCES cloud_emr.admissions(hospital_id,id,"patientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.labour_records ADD FOREIGN KEY(hospital_id,"ancBookingId","patientId") REFERENCES cloud_emr.anc_bookings(hospital_id,id,"patientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.labour_records ADD FOREIGN KEY(hospital_id,cloud_ward_id) REFERENCES cloud_emr.wards(hospital_id,id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_active_labour_patient ON cloud_emr.labour_records(hospital_id,"patientId") WHERE status='ACTIVE';
CREATE UNIQUE INDEX cloud_labour_admission ON cloud_emr.labour_records(hospital_id,"admissionId") WHERE cloud_fetus_count IS NOT NULL;
CREATE UNIQUE INDEX cloud_labour_booking ON cloud_emr.labour_records(hospital_id,"ancBookingId") WHERE cloud_fetus_count IS NOT NULL;
-- Avoid a circular admission/encounter policy expansion. The source maternity ward is derived by start_labour and cannot change during active labour.
CREATE POLICY labour_record_read ON cloud_emr.labour_records FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_fetus_count IS NOT NULL AND ("attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward(cloud_ward_id)));
CREATE POLICY labour_record_insert ON cloud_emr.labour_records FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_fetus_count IS NOT NULL AND "createdById"=cloud_core.clinical_actor('DOCTOR') AND status='ACTIVE' AND EXISTS(SELECT 1 FROM cloud_emr.admissions a JOIN cloud_core.maternity_wards w ON w.hospital_id=a.hospital_id AND w.ward_id=a."wardId" WHERE a.hospital_id=labour_records.hospital_id AND a.id=labour_records."admissionId" AND a."patientId"=labour_records."patientId" AND a.status='ACTIVE' AND a."wardId"=labour_records.cloud_ward_id AND a."admittedById"=labour_records."createdById" AND a.cloud_discharge_requested_at IS NULL));
CREATE POLICY labour_deliver_update ON cloud_emr.labour_records FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "attendingDoctorId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='DELIVERED' AND "attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') AND "deliveryTime" IS NOT NULL);
CREATE POLICY anc_delivered_update ON cloud_emr.anc_bookings FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='DELIVERED' AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR'));
CREATE FUNCTION cloud_emr.labour_actor(p_record text,p_kind text) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT CASE WHEN p_kind='DOCTOR' THEN cloud_core.clinical_actor('DOCTOR') ELSE coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) END
 FROM cloud_emr.labour_records r JOIN cloud_emr.admissions a ON a.hospital_id=r.hospital_id AND a.id=r."admissionId" AND a."patientId"=r."patientId" JOIN cloud_core.maternity_wards w ON w.hospital_id=a.hospital_id AND w.ward_id=a."wardId"
 WHERE r.hospital_id=cloud_core.context_hospital() AND r.id=p_record AND r.status='ACTIVE' AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL AND
 (r."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') OR (p_kind='CLINICIAN' AND cloud_core.assigned_ward(a."wardId")))
$$;
REVOKE ALL ON FUNCTION cloud_emr.labour_actor(text,text) FROM PUBLIC;
ALTER TABLE cloud_emr.labour_observations ADD COLUMN cloud_request_id uuid, ADD COLUMN cloud_fetal_findings jsonb;
CREATE UNIQUE INDEX cloud_labour_observation_request ON cloud_emr.labour_observations(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY labour_observation_read ON cloud_emr.labour_observations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.labour_records r WHERE r.hospital_id=labour_observations.hospital_id AND r.id=labour_observations."labourRecordId"));
CREATE POLICY labour_observation_insert ON cloud_emr.labour_observations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_emr.labour_actor("labourRecordId",'CLINICIAN'));
ALTER TABLE cloud_emr.labour_delivery_outcome ADD COLUMN cloud_baby_number int CHECK(cloud_baby_number BETWEEN 1 AND 20);
CREATE UNIQUE INDEX cloud_delivery_baby_number ON cloud_emr.labour_delivery_outcome(hospital_id,"labourRecordId",cloud_baby_number) WHERE cloud_baby_number IS NOT NULL;
CREATE POLICY labour_delivery_read ON cloud_emr.labour_delivery_outcome FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_baby_number IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.labour_records r WHERE r.hospital_id=labour_delivery_outcome.hospital_id AND r.id=labour_delivery_outcome."labourRecordId"));
CREATE POLICY labour_delivery_insert ON cloud_emr.labour_delivery_outcome FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_baby_number IS NOT NULL AND "deliveredById"=cloud_emr.labour_actor("labourRecordId",'DOCTOR') AND "babyPatientId" IS NULL);
CREATE POLICY labour_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('LABOUR_RECORD_STARTED','LABOUR_OBSERVATION_RECORDED','LABOUR_DELIVERY_RECORDED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
-- Prevent discharge/ward movement during an active labour record in this narrow candidate.
-- Admission INSERT originally uses a subquery against encounters. Encounters also read
-- admission context. Isolate this check as a non-inlined, invoker function, preserving
-- the same actor and patient predicates under FORCE RLS.
CREATE FUNCTION cloud_emr.admission_source_is_draft(p_enc text,p_patient text,p_doc text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=cloud_core.context_hospital() AND e.id=p_enc AND e."patientId"=p_patient AND e."doctorId"=p_doc AND e.status='DRAFT');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.admission_source_is_draft(text,text,text) FROM PUBLIC;
ALTER POLICY admission_owner_insert ON cloud_emr.admissions WITH CHECK(hospital_id=cloud_core.context_hospital() AND "admittedById"=cloud_core.clinical_actor('DOCTOR') AND status='PENDING_BED_ASSIGNMENT' AND "bedId" IS NULL AND "wardId" IS NOT NULL AND cloud_emr.admission_source_is_draft("encounterId","patientId","admittedById"));
CREATE FUNCTION cloud_emr.guard_active_labour_admission() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
BEGIN
 IF (NEW.status IS DISTINCT FROM OLD.status OR NEW."wardId" IS DISTINCT FROM OLD."wardId" OR NEW."bedId" IS DISTINCT FROM OLD."bedId" OR NEW.cloud_discharge_requested_at IS DISTINCT FROM OLD.cloud_discharge_requested_at)
 AND EXISTS(SELECT 1 FROM cloud_emr.labour_records r WHERE r.hospital_id=OLD.hospital_id AND r."admissionId"=OLD.id AND r.status='ACTIVE') THEN RAISE EXCEPTION 'Active labour handover requires separate workflow' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.guard_active_labour_admission() FROM PUBLIC;
CREATE TRIGGER cloud_labour_admission_guard BEFORE UPDATE ON cloud_emr.admissions FOR EACH ROW EXECUTE FUNCTION cloud_emr.guard_active_labour_admission();
CREATE FUNCTION cloud_emr.start_labour(p_admission text,p_booking text,p_onset timestamptz,p_active timestamptz,p_type text,p_parity text,p_risks text,p_count int) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); a cloud_emr.admissions%ROWTYPE; rid text:=gen_random_uuid()::text; pname text; expected int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_onset IS NULL OR p_active IS NULL OR p_onset>p_active OR p_active>now() OR p_type IS NULL OR length(trim(p_type)) NOT BETWEEN 1 AND 50 OR p_parity IS NULL OR length(trim(p_parity)) NOT BETWEEN 1 AND 20 OR length(p_risks)>12000 OR p_count IS NULL OR p_count NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid labour record' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT adm.* INTO a FROM cloud_emr.admissions adm JOIN cloud_core.maternity_wards w ON w.hospital_id=adm.hospital_id AND w.ward_id=adm."wardId" WHERE adm.hospital_id=tenant AND adm.id=p_admission AND adm.status='ACTIVE' AND adm."admittedById"=doc AND adm.cloud_discharge_requested_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned maternity admission not found' USING ERRCODE='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves WHERE hospital_id=tenant AND admission_id=a.id AND completed_at IS NULL) THEN RAISE EXCEPTION 'Pending transfer' USING ERRCODE='23505'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||p_booking,0));
 PERFORM 1 FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND "patientId"=a."patientId" AND status='ACTIVE' AND "bookingOfficerId"=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching ANC booking not found' USING ERRCODE='P0002'; END IF;
 SELECT "noOfFetuses" INTO expected FROM cloud_emr.anc_primary_assessments WHERE hospital_id=tenant AND "bookingId"=p_booking;
 IF expected IS NOT NULL AND expected<>p_count THEN RAISE EXCEPTION 'Fetus count differs from recorded assessment' USING ERRCODE='22023'; END IF;
 SELECT concat_ws(' ',"firstName","lastName") INTO pname FROM cloud_emr.patients WHERE hospital_id=tenant AND id=a."patientId" AND gender='FEMALE';
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible maternal record required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.labour_records(hospital_id,id,"patientId","ancBookingId","admissionId",name,parity,"labourOnsetTime","labourOnsetType","activeLabourDiagnosisTime","riskFactors","createdById","attendingDoctorId",cloud_fetus_count,cloud_ward_id,"updatedAt")
 VALUES(tenant,rid,a."patientId",p_booking,a.id,left(pname,200),p_parity,p_onset AT TIME ZONE 'UTC',p_type,p_active AT TIME ZONE 'UTC',p_risks,doc,doc,p_count,a."wardId",now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'LABOUR_RECORD_STARTED','LabourRecord',rid);
 RETURN jsonb_build_object('id',rid,'admissionId',a.id,'fetusCount',p_count,'status','ACTIVE');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.start_labour(text,text,timestamptz,timestamptz,text,text,text,int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.start_labour(text,text,timestamptz,timestamptz,text,text,text,int) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_labour_observation(p_record text,p_time timestamptz,p_data jsonb,p_fetuses jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; r cloud_emr.labour_records%ROWTYPE; aid text; oid text:=gen_random_uuid()::text; elapsed int; item jsonb; ordinal int:=0; initials text;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 PERFORM cloud_emr.anc_validate_text_fields(p_data,ARRAY['stage','fhrDeceleration','amnioticFluid','fetalPosition','caput','moulding','urineProtein','urineAcetone','medicine','ivFluids','birthCompanion','painRelief','oralFluids','posture']::text[],ARRAY['cervicalDilatationCm','fetalDescent','fhrBaseline','contractionsPer10Min','contractionDurationSec','pulseBpm','systolicBp','diastolicBp','oxytocinUnitsPerLitre','oxytocinDropsPerMin','temperatureC','pushingBegun']::text[]);
 IF p_request IS NULL OR p_time IS NULL OR p_time>now() THEN RAISE EXCEPTION 'Invalid observation time' USING ERRCODE='22023'; END IF;
 IF p_data->>'cervicalDilatationCm' IS NOT NULL AND (jsonb_typeof(p_data->'cervicalDilatationCm')<>'number' OR (p_data->>'cervicalDilatationCm')::numeric NOT BETWEEN 0 AND 10 OR (p_data->>'cervicalDilatationCm')::numeric<>trunc((p_data->>'cervicalDilatationCm')::numeric)) THEN RAISE EXCEPTION 'Invalid cervicalDilatationCm' USING ERRCODE='22023'; END IF;
 IF p_data->>'fetalDescent' IS NOT NULL AND (jsonb_typeof(p_data->'fetalDescent')<>'number' OR (p_data->>'fetalDescent')::numeric NOT BETWEEN 0 AND 5 OR (p_data->>'fetalDescent')::numeric<>trunc((p_data->>'fetalDescent')::numeric)) THEN RAISE EXCEPTION 'Invalid fetalDescent' USING ERRCODE='22023'; END IF;
 IF p_data->>'fhrBaseline' IS NOT NULL AND (jsonb_typeof(p_data->'fhrBaseline')<>'number' OR (p_data->>'fhrBaseline')::numeric NOT BETWEEN 0 AND 300 OR (p_data->>'fhrBaseline')::numeric<>trunc((p_data->>'fhrBaseline')::numeric)) THEN RAISE EXCEPTION 'Invalid fhrBaseline' USING ERRCODE='22023'; END IF;
 IF p_data->>'contractionsPer10Min' IS NOT NULL AND (jsonb_typeof(p_data->'contractionsPer10Min')<>'number' OR (p_data->>'contractionsPer10Min')::numeric NOT BETWEEN 0 AND 20 OR (p_data->>'contractionsPer10Min')::numeric<>trunc((p_data->>'contractionsPer10Min')::numeric)) THEN RAISE EXCEPTION 'Invalid contractionsPer10Min' USING ERRCODE='22023'; END IF;
 IF p_data->>'contractionDurationSec' IS NOT NULL AND (jsonb_typeof(p_data->'contractionDurationSec')<>'number' OR (p_data->>'contractionDurationSec')::numeric NOT BETWEEN 0 AND 600 OR (p_data->>'contractionDurationSec')::numeric<>trunc((p_data->>'contractionDurationSec')::numeric)) THEN RAISE EXCEPTION 'Invalid contractionDurationSec' USING ERRCODE='22023'; END IF;
 IF p_data->>'pulseBpm' IS NOT NULL AND (jsonb_typeof(p_data->'pulseBpm')<>'number' OR (p_data->>'pulseBpm')::numeric NOT BETWEEN 1 AND 350 OR (p_data->>'pulseBpm')::numeric<>trunc((p_data->>'pulseBpm')::numeric)) THEN RAISE EXCEPTION 'Invalid pulseBpm' USING ERRCODE='22023'; END IF;
 IF p_data->>'systolicBp' IS NOT NULL AND (jsonb_typeof(p_data->'systolicBp')<>'number' OR (p_data->>'systolicBp')::numeric NOT BETWEEN 1 AND 350 OR (p_data->>'systolicBp')::numeric<>trunc((p_data->>'systolicBp')::numeric)) THEN RAISE EXCEPTION 'Invalid systolicBp' USING ERRCODE='22023'; END IF;
 IF p_data->>'diastolicBp' IS NOT NULL AND (jsonb_typeof(p_data->'diastolicBp')<>'number' OR (p_data->>'diastolicBp')::numeric NOT BETWEEN 1 AND 250 OR (p_data->>'diastolicBp')::numeric<>trunc((p_data->>'diastolicBp')::numeric)) THEN RAISE EXCEPTION 'Invalid diastolicBp' USING ERRCODE='22023'; END IF;
 IF p_data->>'oxytocinUnitsPerLitre' IS NOT NULL AND (jsonb_typeof(p_data->'oxytocinUnitsPerLitre')<>'number' OR (p_data->>'oxytocinUnitsPerLitre')::numeric NOT BETWEEN 0 AND 10000 OR (p_data->>'oxytocinUnitsPerLitre')::numeric<>trunc((p_data->>'oxytocinUnitsPerLitre')::numeric)) THEN RAISE EXCEPTION 'Invalid oxytocinUnitsPerLitre' USING ERRCODE='22023'; END IF;
 IF p_data->>'oxytocinDropsPerMin' IS NOT NULL AND (jsonb_typeof(p_data->'oxytocinDropsPerMin')<>'number' OR (p_data->>'oxytocinDropsPerMin')::numeric NOT BETWEEN 0 AND 1000 OR (p_data->>'oxytocinDropsPerMin')::numeric<>trunc((p_data->>'oxytocinDropsPerMin')::numeric)) THEN RAISE EXCEPTION 'Invalid oxytocinDropsPerMin' USING ERRCODE='22023'; END IF;
 IF p_data->>'temperatureC' IS NOT NULL AND (jsonb_typeof(p_data->'temperatureC')<>'number' OR (p_data->>'temperatureC')::numeric NOT BETWEEN 20 AND 50) THEN RAISE EXCEPTION 'Invalid temperature' USING ERRCODE='22023'; END IF;
 IF p_data->>'pushingBegun' IS NOT NULL AND jsonb_typeof(p_data->'pushingBegun')<>'boolean' THEN RAISE EXCEPTION 'Invalid pushing status' USING ERRCODE='22023'; END IF;
 IF (p_data->>'diastolicBp')::int>(p_data->>'systolicBp')::int THEN RAISE EXCEPTION 'Invalid BP' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'stage')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'fhrDeceleration')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'amnioticFluid')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'fetalPosition')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'caput')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'moulding')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'urineProtein')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'urineAcetone')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'birthCompanion')>10 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'painRelief')>10 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'oralFluids')>10 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 IF length(p_data->>'posture')>20 THEN RAISE EXCEPTION 'Field too long' USING ERRCODE='22023'; END IF;
 SELECT "admissionId" INTO aid FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=p_record;
 IF aid IS NULL THEN RAISE EXCEPTION 'Labour record not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||aid,0));
 actor:=cloud_emr.labour_actor(p_record,'CLINICIAN');
 IF actor IS NULL THEN RAISE EXCEPTION 'Assigned active labour not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=p_record;
 IF p_time<r."activeLabourDiagnosisTime" AT TIME ZONE 'UTC' THEN RAISE EXCEPTION 'Observation predates active labour' USING ERRCODE='22023'; END IF;
 elapsed:=floor(extract(epoch FROM (p_time-(r."activeLabourDiagnosisTime" AT TIME ZONE 'UTC')))/3600)::int;
 IF elapsed>720 THEN RAISE EXCEPTION 'Observation outside candidate window' USING ERRCODE='22023'; END IF;
 IF r.cloud_fetus_count>1 THEN
  IF p_data->>'fhrBaseline' IS NOT NULL OR p_data->>'fhrDeceleration' IS NOT NULL OR p_data->>'fetalPosition' IS NOT NULL THEN RAISE EXCEPTION 'Use per-fetus findings' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(p_fetuses) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Per-fetus findings required' USING ERRCODE='22023'; END IF;
  IF jsonb_array_length(p_fetuses)<>r.cloud_fetus_count THEN RAISE EXCEPTION 'Fetus count mismatch' USING ERRCODE='22023'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(p_fetuses) LOOP
   PERFORM cloud_emr.anc_validate_text_fields(item,ARRAY['fhrDeceleration','fetalPosition','remarks']::text[],ARRAY['fetusNumber','fhrBaseline']::text[]);
   ordinal:=ordinal+1;
   IF item->'fetusNumber' IS DISTINCT FROM to_jsonb(ordinal) THEN RAISE EXCEPTION 'Fetus identifier mismatch' USING ERRCODE='22023'; END IF;
   IF item->>'fhrBaseline' IS NOT NULL AND (jsonb_typeof(item->'fhrBaseline')<>'number' OR (item->>'fhrBaseline')::numeric NOT BETWEEN 0 AND 300 OR (item->>'fhrBaseline')::numeric<>trunc((item->>'fhrBaseline')::numeric)) THEN RAISE EXCEPTION 'Invalid fetal finding' USING ERRCODE='22023'; END IF;
  END LOOP;
 ELSE
  IF p_fetuses IS NOT NULL AND p_fetuses<>'null'::jsonb THEN RAISE EXCEPTION 'Use singleton legacy fields' USING ERRCODE='22023'; END IF;
 END IF;
 SELECT upper(left("firstName",1)||left("lastName",1)) INTO initials FROM cloud_emr.users WHERE hospital_id=tenant AND id=actor;
 INSERT INTO cloud_emr.labour_observations(hospital_id,id,"labourRecordId","observationTime","hourNumber","recordedById",initials,cloud_request_id,cloud_fetal_findings,"stage","fhrDeceleration","amnioticFluid","fetalPosition","caput","moulding","urineProtein","urineAcetone","medicine","ivFluids","birthCompanion","painRelief","oralFluids","posture","cervicalDilatationCm","fetalDescent","fhrBaseline","contractionsPer10Min","contractionDurationSec","pulseBpm","systolicBp","diastolicBp","oxytocinUnitsPerLitre","oxytocinDropsPerMin","temperatureC","pushingBegun")
 VALUES(tenant,oid,p_record,p_time AT TIME ZONE 'UTC',elapsed,actor,initials,p_request,CASE WHEN r.cloud_fetus_count>1 THEN p_fetuses ELSE NULL END,p_data->>'stage',p_data->>'fhrDeceleration',p_data->>'amnioticFluid',p_data->>'fetalPosition',p_data->>'caput',p_data->>'moulding',p_data->>'urineProtein',p_data->>'urineAcetone',p_data->>'medicine',p_data->>'ivFluids',p_data->>'birthCompanion',p_data->>'painRelief',p_data->>'oralFluids',p_data->>'posture',(p_data->>'cervicalDilatationCm')::int,(p_data->>'fetalDescent')::int,(p_data->>'fhrBaseline')::int,(p_data->>'contractionsPer10Min')::int,(p_data->>'contractionDurationSec')::int,(p_data->>'pulseBpm')::int,(p_data->>'systolicBp')::int,(p_data->>'diastolicBp')::int,(p_data->>'oxytocinUnitsPerLitre')::int,(p_data->>'oxytocinDropsPerMin')::int,(p_data->>'temperatureC')::numeric,(p_data->>'pushingBegun')::boolean);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LABOUR_OBSERVATION_RECORDED','LabourObservation',oid);
 RETURN jsonb_build_object('id',oid,'hourNumber',elapsed,'alertsEvaluated',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_labour_observation(text,timestamptz,jsonb,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_labour_observation(text,timestamptz,jsonb,jsonb,uuid) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_labour_delivery(p_record text,p_babies jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); r cloud_emr.labour_records%ROWTYPE; aid text; item jsonb; ordinal int:=0; born timestamptz; latest timestamptz; last_born timestamptz; n int; k text;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_babies) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Baby outcomes required' USING ERRCODE='22023'; END IF;
 SELECT "admissionId" INTO aid FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=p_record;
 IF aid IS NULL THEN RAISE EXCEPTION 'Labour record not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||aid,0));
 IF cloud_emr.labour_actor(p_record,'DOCTOR') IS NULL THEN RAISE EXCEPTION 'Assigned active labour not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=p_record;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||r."ancBookingId",0));
 IF jsonb_array_length(p_babies)<>r.cloud_fetus_count THEN RAISE EXCEPTION 'Every fetus needs an outcome' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p_babies) LOOP
  PERFORM cloud_emr.anc_validate_text_fields(item,ARRAY['deliveryDatetime','modeOfDelivery','indication','babySex','babyOutcome','notes','thirdStageManagement','perineum','complications','immediatePostnatalBp']::text[],ARRAY['babyNumber','babyBirthWeightG','babyApgar1Min','babyApgar5Min','babyApgar10Min','babyResuscitation','bloodLossMl','secondStageDurationMin','immediatePostnatalPulse']::text[]);
  ordinal:=ordinal+1;
  IF item->'babyNumber' IS DISTINCT FROM to_jsonb(ordinal) OR length(trim(coalesce(item->>'modeOfDelivery',''))) NOT BETWEEN 1 AND 100 OR length(trim(coalesce(item->>'babyOutcome',''))) NOT BETWEEN 1 AND 100 OR length(item->>'babySex')>10 OR length(item->>'immediatePostnatalBp')>20 OR coalesce(item->>'deliveryDatetime','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,3})?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'Explicit baby outcome required' USING ERRCODE='22023'; END IF;
  born:=(item->>'deliveryDatetime')::timestamptz;
  IF born<r."activeLabourDiagnosisTime" AT TIME ZONE 'UTC' OR born>now() OR born<last_born THEN RAISE EXCEPTION 'Invalid birth chronology' USING ERRCODE='22023'; END IF;
  last_born:=born; latest:=greatest(latest,born);
  FOR k IN SELECT unnest(ARRAY['babyApgar1Min','babyApgar5Min','babyApgar10Min','bloodLossMl','secondStageDurationMin','immediatePostnatalPulse']) LOOP
   IF item->>k IS NOT NULL THEN
    IF jsonb_typeof(item->k)<>'number' OR (item->>k)::numeric<>trunc((item->>k)::numeric) OR (item->>k)::numeric NOT BETWEEN 0 AND (CASE WHEN k LIKE 'babyApgar%' THEN 10 WHEN k='immediatePostnatalPulse' THEN 350 ELSE 100000 END) THEN RAISE EXCEPTION 'Invalid outcome measurement' USING ERRCODE='22023'; END IF;
   END IF;
  END LOOP;
  IF item->>'babyBirthWeightG' IS NOT NULL AND (jsonb_typeof(item->'babyBirthWeightG')<>'number' OR (item->>'babyBirthWeightG')::numeric NOT BETWEEN 0.01 AND 9999.99) THEN RAISE EXCEPTION 'Invalid birth weight' USING ERRCODE='22023'; END IF;
  IF item->>'babyResuscitation' IS NOT NULL AND jsonb_typeof(item->'babyResuscitation')<>'boolean' THEN RAISE EXCEPTION 'Invalid resuscitation field' USING ERRCODE='22023'; END IF;
  INSERT INTO cloud_emr.labour_delivery_outcome(hospital_id,id,"labourRecordId",cloud_baby_number,"deliveryDatetime","modeOfDelivery",indication,"deliveredById","babyBirthWeightG","babySex","babyApgar1Min","babyApgar5Min","babyApgar10Min","babyResuscitation","babyOutcome","thirdStageManagement","bloodLossMl",perineum,complications,"secondStageDurationMin","immediatePostnatalBp","immediatePostnatalPulse",notes)
  VALUES(tenant,gen_random_uuid()::text,p_record,ordinal,born AT TIME ZONE 'UTC',item->>'modeOfDelivery',item->>'indication',doc,(item->>'babyBirthWeightG')::numeric,item->>'babySex',(item->>'babyApgar1Min')::int,(item->>'babyApgar5Min')::int,(item->>'babyApgar10Min')::int,(item->>'babyResuscitation')::boolean,item->>'babyOutcome',item->>'thirdStageManagement',(item->>'bloodLossMl')::int,item->>'perineum',item->>'complications',(item->>'secondStageDurationMin')::int,item->>'immediatePostnatalBp',(item->>'immediatePostnatalPulse')::int,item->>'notes');
 END LOOP;
 UPDATE cloud_emr.labour_records SET status='DELIVERED',"deliveryTime"=latest AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_record AND status='ACTIVE';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Delivery conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.anc_bookings SET status='DELIVERED',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=r."ancBookingId" AND status='ACTIVE';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Booking conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'LABOUR_DELIVERY_RECORDED','LabourRecord',p_record);
 RETURN jsonb_build_object('id',p_record,'status','DELIVERED','babyCount',ordinal,'newbornRegistrationPending',true);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_labour_delivery(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_labour_delivery(text,jsonb) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_labour(p_record text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); r jsonb; obs jsonb; births jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 SELECT to_jsonb(t)-'hospital_id' INTO r FROM cloud_emr.labour_records t WHERE hospital_id=tenant AND id=p_record AND cloud_fetus_count IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Labour record not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)-'hospital_id'-'cloud_request_id' ORDER BY q."observationTime",q.id),'[]'::jsonb) INTO obs FROM (SELECT * FROM cloud_emr.labour_observations WHERE hospital_id=tenant AND "labourRecordId"=p_record ORDER BY "observationTime" DESC,id LIMIT 500) q;
 SELECT coalesce(jsonb_agg(to_jsonb(t)-'hospital_id' ORDER BY cloud_baby_number),'[]'::jsonb) INTO births FROM cloud_emr.labour_delivery_outcome t WHERE hospital_id=tenant AND "labourRecordId"=p_record;
 RETURN jsonb_build_object('record',r,'observations',obs,'deliveries',births,'alertsEvaluated',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_labour(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_labour(text) TO zak_cloud_runtime;
COMMIT;
