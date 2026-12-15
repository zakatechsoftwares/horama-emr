-- Disposable actual-schema admission, ward allocation and observations.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.beds ADD UNIQUE(hospital_id,id,"wardId");
ALTER TABLE cloud_emr.admissions ADD FOREIGN KEY(hospital_id,"bedId","wardId") REFERENCES cloud_emr.beds(hospital_id,id,"wardId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr.admissions ADD CHECK(status<>'ACTIVE' OR ("wardId" IS NOT NULL AND "bedId" IS NOT NULL));
CREATE UNIQUE INDEX cloud_active_admission_patient ON cloud_emr.admissions(hospital_id,"patientId") WHERE status IN ('PENDING_PAYMENT','PENDING_BED_ASSIGNMENT','ACTIVE');
CREATE UNIQUE INDEX cloud_active_admission_bed ON cloud_emr.admissions(hospital_id,"bedId") WHERE status='ACTIVE';
CREATE UNIQUE INDEX cloud_source_admission ON cloud_emr.admissions(hospital_id,"encounterId");
ALTER TABLE cloud_emr.admissions ADD COLUMN cloud_allocated_by text, ADD COLUMN cloud_allocated_at timestamptz;
ALTER TABLE cloud_emr.admissions ADD FOREIGN KEY(hospital_id,cloud_allocated_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
CREATE TABLE cloud_core.ward_nurse_assignments(
 hospital_id uuid NOT NULL, staff_id text NOT NULL, ward_id text NOT NULL,
 PRIMARY KEY(hospital_id,staff_id,ward_id),
 FOREIGN KEY(hospital_id,staff_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,ward_id) REFERENCES cloud_emr.wards(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_core.ward_nurse_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.ward_nurse_assignments FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.ward_nurse_assignments FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY ward_assignment_owner_read ON cloud_core.ward_nurse_assignments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND staff_id=cloud_core.clinical_actor('NURSE'));
CREATE FUNCTION cloud_core.assigned_ward(p_ward text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_core.ward_nurse_assignments WHERE hospital_id=cloud_core.context_hospital() AND staff_id=cloud_core.clinical_actor('NURSE') AND ward_id=p_ward)
$$;
REVOKE ALL ON FUNCTION cloud_core.assigned_ward(text) FROM PUBLIC;
CREATE POLICY ward_owner_read ON cloud_emr.wards FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR cloud_core.assigned_ward(id)));
CREATE POLICY bed_owner_read ON cloud_emr.beds FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.assigned_ward("wardId"));
CREATE POLICY bed_owner_allocate ON cloud_emr.beds FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='AVAILABLE' AND cloud_core.assigned_ward("wardId"))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='OCCUPIED' AND cloud_core.assigned_ward("wardId"));
CREATE POLICY admission_owner_read ON cloud_emr.admissions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId")));
CREATE POLICY admission_owner_insert ON cloud_emr.admissions FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "admittedById"=cloud_core.clinical_actor('DOCTOR') AND status='PENDING_BED_ASSIGNMENT' AND "bedId" IS NULL AND "wardId" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=admissions.hospital_id AND e.id=admissions."encounterId" AND e."patientId"=admissions."patientId" AND e."doctorId"=admissions."admittedById" AND e.status='DRAFT'));
CREATE POLICY admission_owner_allocate ON cloud_emr.admissions FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='PENDING_BED_ASSIGNMENT' AND "bedId" IS NULL AND cloud_core.assigned_ward("wardId"))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "bedId" IS NOT NULL AND cloud_allocated_by=cloud_core.clinical_actor('NURSE') AND cloud_core.assigned_ward("wardId"));
CREATE POLICY admission_source_lock ON cloud_emr.encounters FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='DRAFT' AND "doctorId"=cloud_core.clinical_actor('DOCTOR'))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='LOCKED' AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND "lockedAt" IS NOT NULL);
CREATE POLICY admission_nurse_source_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='LOCKED' AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=encounters.hospital_id AND a."encounterId"=encounters.id AND a."patientId"=encounters."patientId" AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId")));
CREATE POLICY admission_handoff_visit ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='WITH_DOCTOR' AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.admissions a ON a.hospital_id=e.hospital_id AND a."encounterId"=e.id AND a."patientId"=e."patientId" WHERE e.hospital_id=visits.hospital_id AND e."visitId"=visits.id AND e."patientId"=visits."patientId" AND e.status='LOCKED' AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId")))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='COMPLETED' AND cloud_core.clinical_actor('NURSE') IS NOT NULL);
CREATE POLICY inpatient_vitals_insert ON cloud_emr.inpatient_vitals FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "recordedById"=cloud_core.clinical_actor('NURSE') AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=inpatient_vitals.hospital_id AND a.id=inpatient_vitals."admissionId" AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId")));
CREATE POLICY inpatient_vitals_read ON cloud_emr.inpatient_vitals FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=inpatient_vitals.hospital_id AND a.id=inpatient_vitals."admissionId" AND a.status='ACTIVE' AND (cloud_core.assigned_ward(a."wardId") OR a."admittedById"=cloud_core.clinical_actor('DOCTOR'))));
CREATE POLICY admission_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('ADMISSION_REQUESTED','ADMISSION_BED_ALLOCATED','INPATIENT_VITALS_RECORDED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.request_admission(p_enc text,p_ward text,p_diagnosis text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; patient text; aid text:=gen_random_uuid()::text; n int;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_ward IS NULL OR length(p_ward)>128 OR p_diagnosis IS NULL OR length(trim(p_diagnosis)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Invalid admission' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,actor);
 PERFORM 1 FROM cloud_emr.wards WHERE hospital_id=tenant AND id=p_ward;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ward not found' USING ERRCODE='P0002'; END IF;
 -- This narrow handoff does not discard already drafted clinical orders.
 IF EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=tenant AND "encounterId"=p_enc) OR EXISTS(SELECT 1 FROM cloud_emr.prescriptions WHERE hospital_id=tenant AND "encounterId"=p_enc) THEN RAISE EXCEPTION 'Draft orders require admission reconciliation' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.admissions(hospital_id,id,"patientId","encounterId","wardId","admittedById",status,"admissionDiagnosis","admissionType","updatedAt")
 VALUES(tenant,aid,patient,p_enc,p_ward,actor,'PENDING_BED_ASSIGNMENT',p_diagnosis,'INPATIENT',now() AT TIME ZONE 'UTC');
 UPDATE cloud_emr.encounters SET status='LOCKED',"lockedAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_enc AND "doctorId"=actor AND status='DRAFT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Admission source conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ADMISSION_REQUESTED','Admission',aid);
 RETURN jsonb_build_object('admissionId',aid,'status','PENDING_BED_ASSIGNMENT','wardId',p_ward);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.request_admission(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.request_admission(text,text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.ward_worklist()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE output jsonb;
BEGIN
 IF cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO output FROM (SELECT id,"patientId","wardId","bedId",status,"admissionDiagnosis" FROM cloud_emr.admissions WHERE hospital_id=cloud_core.context_hospital() AND cloud_core.assigned_ward("wardId") AND status IN ('PENDING_BED_ASSIGNMENT','ACTIVE') ORDER BY "createdAt",id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.ward_worklist() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.ward_worklist() TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.available_ward_beds(p_ward text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE output jsonb;
BEGIN
 IF cloud_core.clinical_actor('NURSE') IS NULL OR NOT cloud_core.assigned_ward(p_ward) THEN RAISE EXCEPTION 'Ward access denied' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO output FROM (SELECT id,"bedNo" FROM cloud_emr.beds WHERE hospital_id=cloud_core.context_hospital() AND "wardId"=p_ward AND status='AVAILABLE' ORDER BY "bedNo",id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.available_ward_beds(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.available_ward_beds(text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.allocate_admission_bed(p_admission text,p_bed text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; a cloud_emr.admissions%ROWTYPE; vid text; n int;
BEGIN
 actor:=cloud_core.clinical_actor('NURSE');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_admission IS NULL OR length(p_admission)>128 OR p_bed IS NULL OR length(p_bed)>128 THEN RAISE EXCEPTION 'Invalid bed allocation' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='PENDING_BED_ASSIGNMENT' AND cloud_core.assigned_ward("wardId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible admission not found' USING ERRCODE='P0002'; END IF;
 UPDATE cloud_emr.beds SET status='OCCUPIED' WHERE hospital_id=tenant AND id=p_bed AND "wardId"=a."wardId" AND status='AVAILABLE';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Bed unavailable' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.admissions SET status='ACTIVE',"bedId"=p_bed,cloud_allocated_by=actor,cloud_allocated_at=now(),"admissionDate"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_admission AND status='PENDING_BED_ASSIGNMENT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Admission conflict' USING ERRCODE='23505'; END IF;
 SELECT "visitId" INTO vid FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=a."encounterId" AND "patientId"=a."patientId" AND status='LOCKED';
 IF vid IS NULL THEN RAISE EXCEPTION 'Source visit missing' USING ERRCODE='23505'; END IF;
 -- Administrative handoff, not patient discharge from the hospital.
 UPDATE cloud_emr.visits SET status='COMPLETED',"checkedOutAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=vid AND "patientId"=a."patientId" AND status='WITH_DOCTOR';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Outpatient handoff conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ADMISSION_BED_ALLOCATED','Admission',p_admission);
 RETURN jsonb_build_object('admissionId',p_admission,'bedId',p_bed,'status','ACTIVE');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.allocate_admission_bed(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.allocate_admission_bed(text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_inpatient_vitals(p_admission text,sys int,dia int,pulse int,resp int,temp numeric,sat numeric,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; oid text:=gen_random_uuid()::text;
BEGIN
 actor:=cloud_core.clinical_actor('NURSE');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_admission IS NULL OR length(p_admission)>128 OR sys IS NULL OR dia IS NULL OR pulse IS NULL OR resp IS NULL OR temp IS NULL OR sat IS NULL OR sys NOT BETWEEN 1 AND 350 OR dia NOT BETWEEN 1 AND 250 OR dia>sys OR pulse NOT BETWEEN 1 AND 350 OR resp NOT BETWEEN 1 AND 150 OR temp NOT BETWEEN 20 AND 50 OR sat NOT BETWEEN 0 AND 100 OR p_note IS NULL OR length(p_note)>4000 THEN RAISE EXCEPTION 'Invalid observation' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 PERFORM 1 FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_core.assigned_ward("wardId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Active assigned admission not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.inpatient_vitals(hospital_id,id,"admissionId","recordedById","bloodPressureSystolic","bloodPressureDiastolic","pulseRate","respiratoryRate",temperature,spo2,notes)
 VALUES(tenant,oid,p_admission,actor,sys,dia,pulse,resp,temp,sat,p_note);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'INPATIENT_VITALS_RECORDED','InpatientVitals',oid);
 RETURN jsonb_build_object('id',oid,'admissionId',p_admission);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_inpatient_vitals(text,int,int,int,int,numeric,numeric,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_inpatient_vitals(text,int,int,int,int,numeric,numeric,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_inpatient_vitals(p_admission text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE output jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM cloud_emr.admissions WHERE hospital_id=cloud_core.context_hospital() AND id=p_admission AND status='ACTIVE' AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Active admission not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO output FROM (SELECT id,"recordedById","bloodPressureSystolic","bloodPressureDiastolic","pulseRate","respiratoryRate",temperature,spo2,notes,"recordedAt" FROM cloud_emr.inpatient_vitals WHERE hospital_id=cloud_core.context_hospital() AND "admissionId"=p_admission ORDER BY "recordedAt" DESC,id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_inpatient_vitals(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_inpatient_vitals(text) TO zak_cloud_runtime;
COMMIT;
