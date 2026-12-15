BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.clinical_actor(kind text) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities a ON a.id=l.identity_id
 JOIN cloud_core.sessions s ON s.identity_id=a.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.hospitals h ON h.id=l.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND a.active AND m.active AND s.revoked_at IS NULL AND s.expires_at>now() AND u."isActive"
 AND h.status IN ('ACTIVE','SUSPENDED')
 AND ((kind='NURSE' AND m.role='NURSE' AND u.role='NURSE') OR (kind='DOCTOR' AND m.role='CLINICIAN' AND u.role='DOCTOR'))
$$;
REVOKE ALL ON FUNCTION cloud_core.clinical_actor(text) FROM PUBLIC;
CREATE POLICY triage_owner_update ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='WAITING_TRIAGE' AND cloud_core.clinical_actor('NURSE') IS NOT NULL)
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='WAITING_DOCTOR' AND "nurseId"=cloud_core.clinical_actor('NURSE'));
CREATE POLICY claim_owner_update ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='WAITING_DOCTOR' AND "doctorId" IS NULL AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL)
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='WITH_DOCTOR' AND "doctorId"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY triage_vitals_insert ON cloud_emr.vital_signs FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND "recordedById"=cloud_core.clinical_actor('NURSE') AND EXISTS(SELECT 1 FROM cloud_emr.visits v WHERE v.hospital_id=vital_signs.hospital_id AND v.id=vital_signs."visitId" AND v.status='WAITING_DOCTOR' AND v."nurseId"=vital_signs."recordedById"));
CREATE POLICY doctor_encounter_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY doctor_encounter_insert ON cloud_emr.encounters FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND "createdById"="doctorId" AND status='DRAFT' AND EXISTS(SELECT 1 FROM cloud_emr.visits v WHERE v.hospital_id=encounters.hospital_id AND v.id=encounters."visitId" AND v."patientId"=encounters."patientId" AND v."doctorId"=encounters."doctorId" AND v.status='WITH_DOCTOR'));
CREATE POLICY doctor_encounter_update ON cloud_emr.encounters FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='DRAFT' AND EXISTS(SELECT 1 FROM cloud_emr.visits v WHERE v.hospital_id=encounters.hospital_id AND v.id=encounters."visitId" AND v."doctorId"=encounters."doctorId" AND v.status='WITH_DOCTOR'))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='DRAFT');
CREATE POLICY clinical_workflow_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('TRIAGE_RECORDED','CONSULTATION_STARTED','CONSULTATION_DRAFT_SAVED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);

CREATE FUNCTION cloud_emr.record_triage(p_visit text,sys int,dia int,pulse int,resp int,temp numeric,sat numeric,wt numeric,ht numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; vid text:=gen_random_uuid()::text; n int; bmi_value numeric;
BEGIN
 actor:=cloud_core.clinical_actor('NURSE');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_visit IS NULL OR length(p_visit)>128 OR sys IS NULL OR dia IS NULL OR pulse IS NULL OR resp IS NULL OR temp IS NULL OR sat IS NULL OR sys NOT BETWEEN 1 AND 350 OR dia NOT BETWEEN 1 AND 250 OR dia>sys OR pulse NOT BETWEEN 1 AND 350 OR resp NOT BETWEEN 1 AND 150 OR temp NOT BETWEEN 20 AND 50 OR sat NOT BETWEEN 0 AND 100 OR (wt IS NOT NULL AND wt NOT BETWEEN 0.1 AND 500) OR (ht IS NOT NULL AND ht NOT BETWEEN 10 AND 300) THEN RAISE EXCEPTION 'Invalid numeric observation' USING ERRCODE='22023'; END IF;
 IF wt IS NOT NULL AND ht IS NOT NULL THEN bmi_value:=round(wt/power(ht/100,2),1); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':clinical-visit:'||p_visit,0));
 PERFORM 1 FROM cloud_emr.visits WHERE hospital_id=tenant AND id=p_visit;
 IF NOT FOUND THEN RAISE EXCEPTION 'Visit not found' USING ERRCODE='P0002'; END IF;
 UPDATE cloud_emr.visits SET status='WAITING_DOCTOR',"nurseId"=actor,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_visit AND status='WAITING_TRIAGE' AND "doctorId" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit not awaiting triage' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.vital_signs(hospital_id,id,"visitId","recordedById",temperature,"bloodPressureSystolic","bloodPressureDiastolic","pulseRate","respiratoryRate",spo2,weight,height,bmi)
 VALUES(tenant,vid,p_visit,actor,temp,sys,dia,pulse,resp,sat,wt,ht,bmi_value);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'TRIAGE_RECORDED','VitalSigns',vid);
 RETURN jsonb_build_object('vitalsId',vid,'visitId',p_visit,'bmi',bmi_value,'status','WAITING_DOCTOR');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_triage(text,int,int,int,int,numeric,numeric,numeric,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_triage(text,int,int,int,int,numeric,numeric,numeric,numeric) TO zak_cloud_runtime;

CREATE FUNCTION cloud_emr.start_consultation(p_visit text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; eid text:=gen_random_uuid()::text; patient_id text; n int;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_visit IS NULL OR length(p_visit)>128 THEN RAISE EXCEPTION 'Invalid visit' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':clinical-visit:'||p_visit,0));
 SELECT "patientId" INTO patient_id FROM cloud_emr.visits WHERE hospital_id=tenant AND id=p_visit;
 IF NOT FOUND THEN RAISE EXCEPTION 'Visit not found' USING ERRCODE='P0002'; END IF;
 UPDATE cloud_emr.visits SET status='WITH_DOCTOR',"doctorId"=actor,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_visit AND status='WAITING_DOCTOR' AND "doctorId" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit unavailable' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.encounters(hospital_id,id,"patientId","visitId","doctorId","createdById","updatedAt") VALUES(tenant,eid,patient_id,p_visit,actor,actor,now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'CONSULTATION_STARTED','Encounter',eid);
 RETURN jsonb_build_object('encounterId',eid,'patientId',patient_id,'visitId',p_visit,'status','DRAFT');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.start_consultation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.start_consultation(text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.save_consultation_draft(p_encounter text,p_history text,p_plan text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; n int;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_encounter IS NULL OR length(p_encounter)>128 OR p_history IS NULL OR length(trim(p_history)) NOT BETWEEN 1 AND 12000 OR p_plan IS NULL OR length(p_plan)>12000 THEN RAISE EXCEPTION 'Invalid draft fields' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.encounters SET "historyOfPresentingComplaint"=p_history,"managementPlan"=p_plan,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_encounter AND "doctorId"=actor AND status='DRAFT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Editable consultation not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'CONSULTATION_DRAFT_SAVED','Encounter',p_encounter);
 RETURN jsonb_build_object('encounterId',p_encounter,'status','DRAFT');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.save_consultation_draft(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.save_consultation_draft(text,text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_owned_consultation(p_encounter text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; result jsonb;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('encounterId',e.id,'patientId',e."patientId",'status',e.status,'history',e."historyOfPresentingComplaint",'plan',e."managementPlan")
 INTO result FROM cloud_emr.encounters e WHERE e.hospital_id=tenant AND e.id=p_encounter AND e."doctorId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Consultation not found' USING ERRCODE='P0002'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_owned_consultation(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_owned_consultation(text) TO zak_cloud_runtime;
COMMIT;
