-- Separate neonatal admission and native SCBU monitoring candidate.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.neonatal_wards(hospital_id uuid NOT NULL,ward_id text NOT NULL,PRIMARY KEY(hospital_id,ward_id),FOREIGN KEY(hospital_id,ward_id) REFERENCES cloud_emr.wards(hospital_id,id) ON DELETE RESTRICT);
ALTER TABLE cloud_core.neonatal_wards ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.neonatal_wards FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.neonatal_wards FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY neonatal_ward_read ON cloud_core.neonatal_wards FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR cloud_core.assigned_ward(ward_id)));
ALTER TABLE cloud_emr.encounters ADD COLUMN cloud_neonatal_outcome_id text;
ALTER TABLE cloud_emr.encounters ADD FOREIGN KEY(hospital_id,cloud_neonatal_outcome_id,"patientId") REFERENCES cloud_emr.labour_delivery_outcome(hospital_id,id,"babyPatientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.encounters ADD CHECK(cloud_neonatal_outcome_id IS NULL OR (type='INPATIENT' AND status='LOCKED' AND "visitId" IS NULL AND "lockedAt" IS NOT NULL));
ALTER TABLE cloud_emr.admissions ADD COLUMN cloud_neonatal_outcome_id text;
ALTER TABLE cloud_emr.admissions ADD FOREIGN KEY(hospital_id,cloud_neonatal_outcome_id,"patientId") REFERENCES cloud_emr.labour_delivery_outcome(hospital_id,id,"babyPatientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.encounters ADD UNIQUE(hospital_id,id,cloud_neonatal_outcome_id,"patientId");
ALTER TABLE cloud_emr.admissions ADD FOREIGN KEY(hospital_id,"encounterId",cloud_neonatal_outcome_id,"patientId") REFERENCES cloud_emr.encounters(hospital_id,id,cloud_neonatal_outcome_id,"patientId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX neonatal_birth_admission_once ON cloud_emr.admissions(hospital_id,cloud_neonatal_outcome_id) WHERE cloud_neonatal_outcome_id IS NOT NULL;
CREATE POLICY neonatal_source_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_neonatal_outcome_id IS NOT NULL AND "doctorId"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY neonatal_source_insert ON cloud_emr.encounters FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_neonatal_outcome_id IS NOT NULL AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND "createdById"="doctorId" AND type='INPATIENT' AND status='LOCKED' AND "visitId" IS NULL AND EXISTS(SELECT 1 FROM cloud_emr.labour_delivery_outcome o JOIN cloud_emr.labour_records r ON r.hospital_id=o.hospital_id AND r.id=o."labourRecordId" WHERE o.hospital_id=encounters.hospital_id AND o.id=encounters.cloud_neonatal_outcome_id AND o."babyPatientId"=encounters."patientId" AND o.cloud_newborn_registered_at IS NOT NULL AND r."attendingDoctorId"=encounters."doctorId" AND r.status='DELIVERED'));
CREATE POLICY neonatal_admission_insert ON cloud_emr.admissions FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_neonatal_outcome_id IS NOT NULL AND "admittedById"=cloud_core.clinical_actor('DOCTOR') AND status='PENDING_BED_ASSIGNMENT' AND "bedId" IS NULL AND EXISTS(SELECT 1 FROM cloud_core.neonatal_wards w WHERE w.hospital_id=admissions.hospital_id AND w.ward_id=admissions."wardId"));
CREATE POLICY neonatal_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action IN ('NEONATAL_ADMISSION_REQUESTED','NEONATAL_COT_ALLOCATED','NEONATAL_OBSERVATION_RECORDED') AND entity='Admission' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.request_neonatal_admission(p_outcome text,p_ward text,p_diagnosis text,p_plan text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); o cloud_emr.labour_delivery_outcome%ROWTYPE; r cloud_emr.labour_records%ROWTYPE; enc text:=gen_random_uuid()::text; aid text:=gen_random_uuid()::text;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_diagnosis,''))) NOT BETWEEN 1 AND 2000 OR length(trim(coalesce(p_plan,''))) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Explicit admission diagnosis and plan required' USING ERRCODE='22023'; END IF;
 SELECT * INTO o FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND id=p_outcome AND cloud_baby_number IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned delivery outcome not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=o."labourRecordId" AND "attendingDoctorId"=doc AND status='DELIVERED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned delivery not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':newborn:'||p_outcome,0));
 SELECT * INTO o FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND id=p_outcome;
 IF o."babyPatientId" IS NULL OR o.cloud_newborn_registered_at IS NULL OR o."babyOutcome" NOT IN ('LIVE_BIRTH','Live Birth','Live birth','Alive') THEN RAISE EXCEPTION 'Registered live-born newborn required' USING ERRCODE='23505'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.neonatal_wards WHERE hospital_id=tenant AND ward_id=p_ward) THEN RAISE EXCEPTION 'Configured neonatal ward required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.encounters(hospital_id,id,cloud_neonatal_outcome_id,"patientId","doctorId","createdById",type,status,"historyOfPresentingComplaint","managementPlan","lockedAt","updatedAt") VALUES(tenant,enc,o.id,o."babyPatientId",doc,doc,'INPATIENT','LOCKED',p_diagnosis,p_plan,now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.admissions(hospital_id,id,cloud_neonatal_outcome_id,"patientId","encounterId","wardId","admittedById",status,"admissionDiagnosis","admissionType","updatedAt") VALUES(tenant,aid,o.id,o."babyPatientId",enc,p_ward,doc,'PENDING_BED_ASSIGNMENT',p_diagnosis,'NEONATAL',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'NEONATAL_ADMISSION_REQUESTED','Admission',aid);
 RETURN jsonb_build_object('admissionId',aid,'newbornId',o."babyPatientId",'wardId',p_ward,'status','PENDING_BED_ASSIGNMENT');
END $$;
CREATE FUNCTION cloud_emr.allocate_neonatal_cot(p_admission text,p_cot text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); nurse text:=cloud_core.clinical_actor('NURSE'); a cloud_emr.admissions%ROWTYPE; n int;
BEGIN
 IF nurse IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND cloud_neonatal_outcome_id IS NOT NULL AND status='PENDING_BED_ASSIGNMENT' AND cloud_core.assigned_ward("wardId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible neonatal admission not found' USING ERRCODE='P0002'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.neonatal_wards WHERE hospital_id=tenant AND ward_id=a."wardId") THEN RAISE EXCEPTION 'Configured neonatal ward required' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.beds SET status='OCCUPIED' WHERE hospital_id=tenant AND id=p_cot AND "wardId"=a."wardId" AND status='AVAILABLE';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Cot unavailable' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.admissions SET status='ACTIVE',"bedId"=p_cot,cloud_allocated_by=nurse,cloud_allocated_at=now(),"admissionDate"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_admission AND status='PENDING_BED_ASSIGNMENT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Admission conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,nurse,'NEONATAL_COT_ALLOCATED','Admission',p_admission);
 RETURN jsonb_build_object('admissionId',p_admission,'cotId',p_cot,'status','ACTIVE');
END $$;
ALTER TABLE cloud_emr.neonatal_observations ADD COLUMN cloud_request_id uuid, ADD COLUMN cloud_observed_at timestamptz;
CREATE UNIQUE INDEX neonatal_observation_request ON cloud_emr.neonatal_observations(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY neonatal_observation_read ON cloud_emr.neonatal_observations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=neonatal_observations.hospital_id AND a.id=neonatal_observations."admissionId" AND a.cloud_neonatal_outcome_id IS NOT NULL AND (a."admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward(a."wardId"))));
CREATE POLICY neonatal_observation_insert ON cloud_emr.neonatal_observations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND cloud_observed_at IS NOT NULL AND "recordedById"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=neonatal_observations.hospital_id AND a.id=neonatal_observations."admissionId" AND a.cloud_neonatal_outcome_id IS NOT NULL AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL AND (a."admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward(a."wardId"))));
CREATE FUNCTION cloud_emr.record_scbu_observation(p_admission text,p_at timestamptz,p_findings jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); a cloud_emr.admissions%ROWTYPE; k text; n numeric; oid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_at IS NULL OR NOT isfinite(p_at) OR p_at>clock_timestamp() OR jsonb_typeof(p_findings) IS DISTINCT FROM 'object' OR octet_length(p_findings::text)>20000 OR NOT cloud_core.newborn_obs_text(p_findings,'notes',4000) OR NOT EXISTS(SELECT 1 FROM jsonb_object_keys(p_findings) j WHERE j<>'notes') THEN RAISE EXCEPTION 'Observed findings, notes and valid timestamp required' USING ERRCODE='22023'; END IF;
 FOR k IN SELECT key FROM jsonb_each(p_findings) WHERE key<>'notes' LOOP
  IF k IN ('temperature','heartRate','respiratoryRate','spo2','bloodGlucose','weightG','feedVolumeMl','ivFluidMl') THEN
   IF jsonb_typeof(p_findings->k)<>'number' THEN RAISE EXCEPTION 'Numeric finding required' USING ERRCODE='22023'; END IF;
   n:=(p_findings->>k)::numeric;
   IF n<0 OR (k IN ('heartRate','respiratoryRate','weightG') AND n<>trunc(n)) OR (k='temperature' AND n>99.9) OR (k='spo2' AND n>100) OR (k IN ('heartRate','respiratoryRate','bloodGlucose') AND n>1000) OR (k IN ('weightG','feedVolumeMl','ivFluidMl') AND n>100000) THEN RAISE EXCEPTION 'Finding outside storage bounds' USING ERRCODE='22023'; END IF;
  ELSIF k IN ('urine','apnoea','phototherapy') THEN
   IF jsonb_typeof(p_findings->k)<>'boolean' THEN RAISE EXCEPTION 'Explicit boolean required' USING ERRCODE='22023'; END IF;
  ELSIF k IN ('oxygen','feedType','vomitAspirate','stool','jaundice','cotOrIncubator') THEN
   IF NOT cloud_core.newborn_obs_text(p_findings,k,1000) THEN RAISE EXCEPTION 'Explicit finding required' USING ERRCODE='22023'; END IF;
  ELSE RAISE EXCEPTION 'Unexpected finding field' USING ERRCODE='22023'; END IF;
 END LOOP;

 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND cloud_neonatal_outcome_id IS NOT NULL AND status='ACTIVE' AND cloud_discharge_requested_at IS NULL AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Active assigned neonatal admission required' USING ERRCODE='P0002'; END IF;
 IF p_at<a."admissionDate" AT TIME ZONE 'UTC' THEN RAISE EXCEPTION 'Observation predates neonatal admission' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.neonatal_observations(hospital_id,id,"admissionId","recordedById",cloud_observed_at,cloud_request_id,temperature,"heartRate","respiratoryRate",spo2,oxygen,"bloodGlucose","weightG","feedType","feedVolumeMl","ivFluidMl","vomitAspirate",urine,stool,jaundice,apnoea,phototherapy,"cotOrIncubator",notes)
 VALUES(tenant,oid,a.id,actor,p_at,p_request,(p_findings->>'temperature')::double precision,(p_findings->>'heartRate')::int,(p_findings->>'respiratoryRate')::int,(p_findings->>'spo2')::double precision,p_findings->>'oxygen',(p_findings->>'bloodGlucose')::double precision,(p_findings->>'weightG')::int,p_findings->>'feedType',(p_findings->>'feedVolumeMl')::double precision,(p_findings->>'ivFluidMl')::double precision,p_findings->>'vomitAspirate',(p_findings->>'urine')::boolean,p_findings->>'stool',p_findings->>'jaundice',(p_findings->>'apnoea')::boolean,(p_findings->>'phototherapy')::boolean,p_findings->>'cotOrIncubator',p_findings->>'notes');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'NEONATAL_OBSERVATION_RECORDED','Admission',a.id);
 RETURN jsonb_build_object('id',oid,'admissionId',a.id,'newbornId',a."patientId",'clinicalAlertsEvaluated',false);
END $$;
CREATE FUNCTION cloud_emr.read_scbu_observations(p_admission text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); a cloud_emr.admissions%ROWTYPE; result jsonb;
BEGIN
 IF coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND cloud_neonatal_outcome_id IS NOT NULL AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned neonatal admission not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id'-'cloud_request_id' ORDER BY cloud_observed_at,id),'[]'::jsonb) INTO result FROM cloud_emr.neonatal_observations x WHERE hospital_id=tenant AND "admissionId"=a.id AND cloud_request_id IS NOT NULL;
 RETURN jsonb_build_object('admissionId',a.id,'newbornId',a."patientId",'status',a.status,'observations',result,'clinicalAlertsEvaluated',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.request_neonatal_admission(text,text,text,text),cloud_emr.allocate_neonatal_cot(text,text),cloud_emr.record_scbu_observation(text,timestamptz,jsonb,uuid),cloud_emr.read_scbu_observations(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.request_neonatal_admission(text,text,text,text),cloud_emr.allocate_neonatal_cot(text,text),cloud_emr.record_scbu_observation(text,timestamptz,jsonb,uuid),cloud_emr.read_scbu_observations(text) TO zak_cloud_runtime;
COMMIT;
