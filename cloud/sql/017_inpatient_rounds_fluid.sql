-- Disposable actual-schema inpatient ward-round and fluid observation candidate.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.admissions ADD UNIQUE(hospital_id,id,"patientId");
ALTER TABLE cloud_emr.encounters ADD FOREIGN KEY(hospital_id,"admissionId","patientId") REFERENCES cloud_emr.admissions(hospital_id,id,"patientId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr.encounters ADD COLUMN cloud_round_request_id uuid;
CREATE UNIQUE INDEX cloud_round_request ON cloud_emr.encounters(hospital_id,cloud_round_request_id) WHERE cloud_round_request_id IS NOT NULL;
CREATE POLICY ward_round_insert ON cloud_emr.encounters FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND "createdById"="doctorId" AND type='INPATIENT' AND status='LOCKED' AND "visitId" IS NULL AND "admissionId" IS NOT NULL AND cloud_round_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=encounters.hospital_id AND a.id=encounters."admissionId" AND a."patientId"=encounters."patientId" AND a.status='ACTIVE' AND a."admittedById"=encounters."doctorId"));
CREATE POLICY ward_round_nurse_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND type='INPATIENT' AND status='LOCKED' AND cloud_round_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=encounters.hospital_id AND a.id=encounters."admissionId" AND a."patientId"=encounters."patientId" AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId")));
ALTER TABLE cloud_emr.inpatient_vitals ADD COLUMN cloud_fluid_start timestamptz, ADD COLUMN cloud_fluid_end timestamptz, ADD COLUMN cloud_fluid_request_id uuid;
ALTER TABLE cloud_emr.inpatient_vitals ADD CHECK((cloud_fluid_start IS NULL AND cloud_fluid_end IS NULL AND cloud_fluid_request_id IS NULL) OR (cloud_fluid_start IS NOT NULL AND cloud_fluid_end IS NOT NULL AND cloud_fluid_end>cloud_fluid_start AND cloud_fluid_request_id IS NOT NULL AND ("oralFluid" IS NOT NULL OR "ivFluid" IS NOT NULL OR "urineOutput" IS NOT NULL OR "drainOutput" IS NOT NULL)));
ALTER TABLE cloud_emr.inpatient_vitals ADD CHECK(("oralFluid" IS NULL OR "oralFluid">=0) AND ("ivFluid" IS NULL OR "ivFluid">=0) AND ("urineOutput" IS NULL OR "urineOutput">=0) AND ("drainOutput" IS NULL OR "drainOutput">=0));
CREATE UNIQUE INDEX cloud_fluid_request ON cloud_emr.inpatient_vitals(hospital_id,cloud_fluid_request_id) WHERE cloud_fluid_request_id IS NOT NULL;
CREATE POLICY ward_round_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('INPATIENT_ROUND_RECORDED','INPATIENT_FLUID_RECORDED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.record_ward_round(p_admission text,p_events text,p_plan text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; a cloud_emr.admissions%ROWTYPE; eid text:=gen_random_uuid()::text;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_admission IS NULL OR length(p_admission)>128 OR p_events IS NULL OR length(trim(p_events)) NOT BETWEEN 1 AND 12000 OR p_plan IS NULL OR length(trim(p_plan)) NOT BETWEEN 1 AND 12000 OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid ward round' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND "admittedById"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned active admission not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.encounters(hospital_id,id,"patientId","admissionId","doctorId","createdById",type,status,"intervalEvents","managementPlan","submittedAt","lockedAt","updatedAt",cloud_round_request_id)
 VALUES(tenant,eid,a."patientId",a.id,actor,actor,'INPATIENT','LOCKED',p_events,p_plan,now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC',p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'INPATIENT_ROUND_RECORDED','Encounter',eid);
 RETURN jsonb_build_object('id',eid,'admissionId',a.id,'status','LOCKED');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_ward_round(text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_ward_round(text,text,text,uuid) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_ward_rounds(p_admission text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE output jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM cloud_emr.admissions WHERE hospital_id=cloud_core.context_hospital() AND id=p_admission AND status='ACTIVE' AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Active admission not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."createdAt" DESC,q.id),'[]'::jsonb) INTO output FROM (SELECT id,"doctorId","intervalEvents","managementPlan","createdAt","lockedAt" FROM cloud_emr.encounters WHERE hospital_id=cloud_core.context_hospital() AND "admissionId"=p_admission AND type='INPATIENT' AND status='LOCKED' AND cloud_round_request_id IS NOT NULL ORDER BY "createdAt" DESC,id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_ward_rounds(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_ward_rounds(text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_fluid_interval(p_admission text,p_start timestamptz,p_end timestamptz,p_oral int,p_iv int,p_urine int,p_drain int,p_note text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; a cloud_emr.admissions%ROWTYPE; oid text:=gen_random_uuid()::text;
BEGIN
 actor:=cloud_core.clinical_actor('NURSE');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_admission IS NULL OR length(p_admission)>128 OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start OR p_end>now() OR p_end-p_start>interval '24 hours' OR (p_oral IS NULL AND p_iv IS NULL AND p_urine IS NULL AND p_drain IS NULL) OR p_oral NOT BETWEEN 0 AND 100000 OR p_iv NOT BETWEEN 0 AND 100000 OR p_urine NOT BETWEEN 0 AND 100000 OR p_drain NOT BETWEEN 0 AND 100000 OR p_note IS NULL OR length(p_note)>4000 OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid fluid observation' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_core.assigned_ward("wardId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned active admission not found' USING ERRCODE='P0002'; END IF;
 IF p_start<(a."admissionDate" AT TIME ZONE 'UTC') THEN RAISE EXCEPTION 'Observation predates admission' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.inpatient_vitals WHERE hospital_id=tenant AND "admissionId"=p_admission AND cloud_fluid_start<p_end AND cloud_fluid_end>p_start) THEN RAISE EXCEPTION 'Overlapping fluid interval' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.inpatient_vitals(hospital_id,id,"admissionId","recordedById","oralFluid","ivFluid","urineOutput","drainOutput",notes,cloud_fluid_start,cloud_fluid_end,cloud_fluid_request_id)
 VALUES(tenant,oid,a.id,actor,p_oral,p_iv,p_urine,p_drain,p_note,p_start,p_end,p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'INPATIENT_FLUID_RECORDED','InpatientVitals',oid);
 RETURN jsonb_build_object('id',oid,'admissionId',a.id);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_fluid_interval(text,timestamptz,timestamptz,int,int,int,int,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_fluid_interval(text,timestamptz,timestamptz,int,int,int,int,text,uuid) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_fluid_intervals(p_admission text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE output jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM cloud_emr.admissions WHERE hospital_id=cloud_core.context_hospital() AND id=p_admission AND status='ACTIVE' AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Active admission not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."startAt",q.id),'[]'::jsonb) INTO output FROM (SELECT id,"recordedById",cloud_fluid_start AS "startAt",cloud_fluid_end AS "endAt","oralFluid","ivFluid","urineOutput","drainOutput",CASE WHEN "oralFluid" IS NOT NULL AND "ivFluid" IS NOT NULL AND "urineOutput" IS NOT NULL AND "drainOutput" IS NOT NULL THEN "oralFluid"+"ivFluid"-"urineOutput"-"drainOutput" ELSE NULL END AS "recordedNetMl",notes FROM cloud_emr.inpatient_vitals WHERE hospital_id=cloud_core.context_hospital() AND "admissionId"=p_admission AND cloud_fluid_request_id IS NOT NULL ORDER BY cloud_fluid_start DESC,id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_fluid_intervals(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_fluid_intervals(text) TO zak_cloud_runtime;
COMMIT;
