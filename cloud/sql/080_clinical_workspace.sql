-- 080: bounded role-specific worklists; no new clinical mutation authority.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY clinical_workspace_patient_read ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.registration_staff() IS NOT NULL OR cloud_core.clinical_actor('NURSE') IS NOT NULL OR cloud_core.clinical_actor('DOCTOR') IS NOT NULL));
CREATE FUNCTION cloud_emr.read_clinical_workspace(p_number text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); reg text:=cloud_core.registration_staff(); nurse text:=cloud_core.clinical_actor('NURSE'); doc text:=cloud_core.clinical_actor('DOCTOR'); work jsonb; patients jsonb:='[]'::jsonb; services jsonb:='[]'::jsonb; mode text;
BEGIN
 IF reg IS NULL AND nurse IS NULL AND doc IS NULL THEN RAISE EXCEPTION 'Supported active clinical role required' USING ERRCODE='42501';END IF;
 IF p_number IS NOT NULL AND (reg IS NULL OR length(trim(p_number)) NOT BETWEEN 1 AND 40) THEN RAISE EXCEPTION 'Exact registration search required' USING ERRCODE='22023';END IF;
 mode:=CASE WHEN reg IS NOT NULL THEN 'REGISTRATION' WHEN nurse IS NOT NULL THEN 'TRIAGE' ELSE 'CONSULTATION' END;
 IF reg IS NOT NULL THEN
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO patients FROM (SELECT id,"hospitalNumber","firstName","lastName" FROM cloud_emr.patients WHERE hospital_id=tenant AND "hospitalNumber"=p_number LIMIT 1) q;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id),'[]'::jsonb) INTO services FROM (SELECT id,name FROM cloud_emr.services WHERE hospital_id=tenant AND category='REGISTRATION' AND "isActive" AND price=0 ORDER BY name,id LIMIT 100) q;
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."visitDate",q."queueNumber",q."visitId"),'[]'::jsonb) INTO work FROM (
 SELECT v.id AS "visitId",v."queueNumber",v."visitDate",v.status::text AS status,p."hospitalNumber",p."firstName",p."lastName",
 CASE WHEN doc IS NOT NULL AND v."doctorId"=doc THEN e.id END AS "encounterId"
 FROM cloud_emr.visits v JOIN cloud_emr.patients p ON p.hospital_id=v.hospital_id AND p.id=v."patientId"
 LEFT JOIN cloud_emr.encounters e ON e.hospital_id=v.hospital_id AND e."visitId"=v.id AND e."doctorId"=doc
 WHERE v.hospital_id=tenant AND v.type='OUTPATIENT' AND
 ((reg IS NOT NULL AND (v."visitDate"+interval '1 hour')::date=(now() AT TIME ZONE 'Africa/Lagos')::date AND v.status IN ('WAITING_PAYMENT','WAITING_TRIAGE','WAITING_DOCTOR','WITH_DOCTOR'))
 OR (nurse IS NOT NULL AND v.status='WAITING_TRIAGE' AND v."doctorId" IS NULL)
 OR (doc IS NOT NULL AND ((v.status='WAITING_DOCTOR' AND v."doctorId" IS NULL) OR (v.status='WITH_DOCTOR' AND v."doctorId"=doc AND e.status='DRAFT'))))
 ORDER BY v."visitDate",v."queueNumber",v.id LIMIT 100
 ) q;
 RETURN jsonb_build_object('hospitalId',tenant,'mode',mode,'worklist',work,'patients',patients,'freeRegistrationServices',services,'limit',100,'clinicalCompletionEnabled',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_clinical_workspace(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_clinical_workspace(text) TO zak_cloud_runtime;
COMMIT;
