-- Candidate ward handover and uncomplicated discharge. No payment gate.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_ward_moves (
 hospital_id uuid NOT NULL, id text NOT NULL, admission_id text NOT NULL, source_ward text NOT NULL, source_bed text NOT NULL, target_ward text NOT NULL, target_bed text,
 requested_by text NOT NULL, admitting_doctor text NOT NULL, reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000), requested_at timestamptz NOT NULL DEFAULT now(),
 completed_by text, completed_at timestamptz,
 PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,admission_id) REFERENCES cloud_emr.admissions(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,source_bed,source_ward) REFERENCES cloud_emr.beds(hospital_id,id,"wardId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,target_ward) REFERENCES cloud_emr.wards(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,target_bed,target_ward) REFERENCES cloud_emr.beds(hospital_id,id,"wardId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,admitting_doctor) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,requested_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,completed_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 CHECK((completed_at IS NULL AND completed_by IS NULL AND target_bed IS NULL) OR (completed_at IS NOT NULL AND completed_by IS NOT NULL AND target_bed IS NOT NULL AND target_bed<>source_bed))
);
CREATE UNIQUE INDEX cloud_move_pending ON cloud_emr.cloud_ward_moves(hospital_id,admission_id) WHERE completed_at IS NULL;
ALTER TABLE cloud_emr.cloud_ward_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_ward_moves FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_ward_moves FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY move_read ON cloud_emr.cloud_ward_moves FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (admitting_doctor=cloud_core.clinical_actor('DOCTOR') OR requested_by=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward(source_ward) OR cloud_core.assigned_ward(target_ward)));
CREATE POLICY move_insert ON cloud_emr.cloud_ward_moves FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND completed_at IS NULL AND (requested_by=cloud_core.clinical_actor('DOCTOR') OR (source_ward=target_ward AND requested_by=cloud_core.clinical_actor('NURSE') AND cloud_core.assigned_ward(source_ward))));
CREATE POLICY move_complete ON cloud_emr.cloud_ward_moves FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND completed_at IS NULL AND cloud_core.assigned_ward(target_ward)) WITH CHECK(hospital_id=cloud_core.context_hospital() AND completed_at IS NOT NULL AND completed_by=cloud_core.clinical_actor('NURSE') AND cloud_core.assigned_ward(target_ward));
CREATE POLICY move_admission_read ON cloud_emr.admissions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves m WHERE m.hospital_id=admissions.hospital_id AND m.admission_id=admissions.id AND m.completed_at IS NULL AND cloud_core.assigned_ward(m.target_ward)));
CREATE POLICY move_admission_update ON cloud_emr.admissions FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves m WHERE m.hospital_id=admissions.hospital_id AND m.admission_id=admissions.id AND m.completed_at IS NULL AND m.source_ward=admissions."wardId" AND m.source_bed=admissions."bedId" AND cloud_core.assigned_ward(m.target_ward))) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND cloud_core.assigned_ward("wardId") AND EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves m WHERE m.hospital_id=admissions.hospital_id AND m.admission_id=admissions.id AND m.completed_at IS NULL AND m.target_ward=admissions."wardId"));
CREATE POLICY move_source_bed_read ON cloud_emr.beds FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves m WHERE m.hospital_id=beds.hospital_id AND m.source_bed=beds.id AND m.source_ward=beds."wardId" AND m.completed_at IS NULL AND cloud_core.assigned_ward(m.target_ward)));
CREATE POLICY move_source_bed_release ON cloud_emr.beds FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='OCCUPIED' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves m WHERE m.hospital_id=beds.hospital_id AND m.source_bed=beds.id AND m.source_ward=beds."wardId" AND m.completed_at IS NULL AND cloud_core.assigned_ward(m.target_ward))) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='AVAILABLE' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves m WHERE m.hospital_id=beds.hospital_id AND m.source_bed=beds.id AND m.source_ward=beds."wardId" AND m.completed_at IS NULL AND cloud_core.assigned_ward(m.target_ward)));
-- Discharge decision is separate from physical checkout; no invoice/payment dependency.
ALTER TABLE cloud_emr.admissions ADD COLUMN cloud_discharge_requested_at timestamptz, ADD COLUMN cloud_discharge_requested_by text, ADD COLUMN cloud_checked_out_by text;
ALTER TABLE cloud_emr.admissions ADD FOREIGN KEY(hospital_id,cloud_discharge_requested_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT, ADD FOREIGN KEY(hospital_id,cloud_checked_out_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
CREATE POLICY discharge_order ON cloud_emr.admissions FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "admittedById"=cloud_core.clinical_actor('DOCTOR') AND cloud_discharge_requested_at IS NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "admittedById"=cloud_core.clinical_actor('DOCTOR') AND cloud_discharge_requested_by="admittedById" AND cloud_discharge_requested_at IS NOT NULL);
CREATE POLICY discharge_checkout ON cloud_emr.admissions FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND cloud_core.assigned_ward("wardId") AND cloud_discharge_requested_at IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='DISCHARGED' AND cloud_core.assigned_ward("wardId") AND cloud_checked_out_by=cloud_core.clinical_actor('NURSE') AND "dischargeDate" IS NOT NULL);
CREATE POLICY discharge_bed_release ON cloud_emr.beds FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='OCCUPIED' AND cloud_core.assigned_ward("wardId") AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=beds.hospital_id AND a."bedId"=beds.id AND a."wardId"=beds."wardId" AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NOT NULL)) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='AVAILABLE' AND cloud_core.assigned_ward("wardId"));
CREATE POLICY lifecycle_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('WARD_MOVE_REQUESTED','WARD_MOVE_COMPLETED','DISCHARGE_REQUESTED','DISCHARGE_COMPLETED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);

CREATE FUNCTION cloud_emr.request_ward_move(p_admission text,p_ward text,p_reason text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); nurse text:=cloud_core.clinical_actor('NURSE'); a cloud_emr.admissions%ROWTYPE; mid text:=gen_random_uuid()::text;
BEGIN
 IF doc IS NULL AND nurse IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 IF p_ward IS NULL OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Invalid transfer' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND (("admittedById"=doc) OR (cloud_core.assigned_ward("wardId") AND "wardId"=p_ward));
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible admission not found' USING ERRCODE='P0002'; END IF;
 IF a.cloud_discharge_requested_at IS NOT NULL THEN RAISE EXCEPTION 'Discharge already requested' USING ERRCODE='23505'; END IF;
 PERFORM 1 FROM cloud_emr.wards WHERE hospital_id=tenant AND id=p_ward;
 IF NOT FOUND THEN RAISE EXCEPTION 'Destination ward not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.cloud_ward_moves(hospital_id,id,admission_id,source_ward,source_bed,target_ward,requested_by,admitting_doctor,reason) VALUES(tenant,mid,a.id,a."wardId",a."bedId",p_ward,coalesce(doc,nurse),a."admittedById",p_reason);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,coalesce(doc,nurse),'WARD_MOVE_REQUESTED','Admission',a.id);
 RETURN jsonb_build_object('id',mid,'admissionId',a.id,'status','PENDING','sourceBedId',a."bedId");
END $$;
REVOKE ALL ON FUNCTION cloud_emr.request_ward_move(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.request_ward_move(text,text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.pending_ward_moves() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE result jsonb;
BEGIN
 IF cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (SELECT id,admission_id,source_ward,source_bed,target_ward,reason,requested_at FROM cloud_emr.cloud_ward_moves WHERE hospital_id=cloud_core.context_hospital() AND completed_at IS NULL AND cloud_core.assigned_ward(target_ward) ORDER BY requested_at,id LIMIT 100) q;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.pending_ward_moves() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.pending_ward_moves() TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.complete_ward_move(p_move text,p_bed text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); nurse text:=cloud_core.clinical_actor('NURSE'); m cloud_emr.cloud_ward_moves%ROWTYPE; n int;
BEGIN
 IF nurse IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Handover and bed readiness confirmation required' USING ERRCODE='22023'; END IF;
 SELECT * INTO m FROM cloud_emr.cloud_ward_moves WHERE hospital_id=tenant AND id=p_move AND completed_at IS NULL AND cloud_core.assigned_ward(target_ward);
 IF NOT FOUND THEN RAISE EXCEPTION 'Pending transfer not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||m.admission_id,0));
 SELECT * INTO m FROM cloud_emr.cloud_ward_moves WHERE hospital_id=tenant AND id=p_move AND completed_at IS NULL AND cloud_core.assigned_ward(target_ward);
 IF NOT FOUND THEN RAISE EXCEPTION 'Pending transfer not found' USING ERRCODE='P0002'; END IF;
 IF p_bed IS NULL OR p_bed=m.source_bed THEN RAISE EXCEPTION 'New bed required' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.beds SET status='OCCUPIED' WHERE hospital_id=tenant AND id=p_bed AND "wardId"=m.target_ward AND status='AVAILABLE';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Destination bed unavailable' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.admissions SET "wardId"=m.target_ward,"bedId"=p_bed,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=m.admission_id AND status='ACTIVE' AND "wardId"=m.source_ward AND "bedId"=m.source_bed AND cloud_discharge_requested_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Admission changed' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.beds SET status='AVAILABLE' WHERE hospital_id=tenant AND id=m.source_bed AND "wardId"=m.source_ward AND status='OCCUPIED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Source bed release conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.cloud_ward_moves SET target_bed=p_bed,completed_by=nurse,completed_at=now() WHERE hospital_id=tenant AND id=p_move AND completed_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Move conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,nurse,'WARD_MOVE_COMPLETED','Admission',m.admission_id);
 RETURN jsonb_build_object('id',p_move,'admissionId',m.admission_id,'status','COMPLETED','wardId',m.target_ward,'bedId',p_bed);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.complete_ward_move(text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.complete_ward_move(text,text,boolean) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.request_discharge(p_admission text,p_diagnosis text,p_summary text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); n int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_diagnosis IS NULL OR length(trim(p_diagnosis)) NOT BETWEEN 1 AND 2000 OR p_summary IS NULL OR length(trim(p_summary)) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Diagnosis and summary required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 PERFORM 1 FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND "admittedById"=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible admission not found' USING ERRCODE='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_ward_moves WHERE hospital_id=tenant AND admission_id=p_admission AND completed_at IS NULL) THEN RAISE EXCEPTION 'Pending ward handover' USING ERRCODE='23505'; END IF;
 -- Narrow prototype: medicated discharge needs a separate reviewed reconciliation workflow.
 -- This is not a clinical decision or a reason to physically detain a patient.
 IF EXISTS(SELECT 1 FROM cloud_emr.prescriptions p JOIN cloud_emr.encounters e ON e.hospital_id=p.hospital_id AND e.id=p."encounterId" WHERE p.hospital_id=tenant AND e."admissionId"=p_admission) THEN RAISE EXCEPTION 'Medication discharge reconciliation not enabled' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.admissions SET "finalDiagnosis"=p_diagnosis,"dischargeSummary"=p_summary,cloud_discharge_requested_at=now(),cloud_discharge_requested_by=doc,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_discharge_requested_at IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Discharge already requested' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'DISCHARGE_REQUESTED','Admission',p_admission);
 RETURN jsonb_build_object('admissionId',p_admission,'status','PENDING_CHECKOUT');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.request_discharge(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.request_discharge(text,text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.checkout_discharge(p_admission text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); nurse text:=cloud_core.clinical_actor('NURSE'); a cloud_emr.admissions%ROWTYPE; n int;
BEGIN
 IF nurse IS NULL THEN RAISE EXCEPTION 'Unauthorized nurse' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Actual departure and bed readiness confirmation required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||p_admission,0));
 SELECT * INTO a FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_core.assigned_ward("wardId") AND cloud_discharge_requested_at IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Pending discharge not found' USING ERRCODE='P0002'; END IF;
 UPDATE cloud_emr.beds SET status='AVAILABLE' WHERE hospital_id=tenant AND id=a."bedId" AND "wardId"=a."wardId" AND status='OCCUPIED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Bed release conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.admissions SET status='DISCHARGED',"dischargeDate"=now() AT TIME ZONE 'UTC',cloud_checked_out_by=nurse,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_admission AND status='ACTIVE' AND cloud_discharge_requested_at IS NOT NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Discharge conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,nurse,'DISCHARGE_COMPLETED','Admission',p_admission);
 RETURN jsonb_build_object('admissionId',p_admission,'status','DISCHARGED','releasedBedId',a."bedId");
END $$;
REVOKE ALL ON FUNCTION cloud_emr.checkout_discharge(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.checkout_discharge(text,boolean) TO zak_cloud_runtime;
COMMIT;
