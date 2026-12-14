-- The ward board projects beds and active admissions from assigned wards only.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY horama_ward_board_patient ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_ward_board'
 AND cloud_core.clinical_actor('NURSE') IS NOT NULL
 AND EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=patients.hospital_id
   AND a."patientId"=patients.id AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId"))
);
CREATE FUNCTION cloud_emr.horama_ward_board() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); result jsonb;
BEGIN
 IF cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Ward nursing access required' USING ERRCODE='42501'; END IF;
 PERFORM set_config('zakatech.view','horama_ward_board',true);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',w.id,'name',w.name,'description',w.description,
  'beds',coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'bedNo',b."bedNo",'status',b.status,
   'admissions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'patient',jsonb_build_object(
    'firstName',p."firstName",'lastName',p."lastName",'hospitalNumber',p."hospitalNumber"),
    'admissionDiagnosis',a."admissionDiagnosis",'admissionDate',a."admissionDate" AT TIME ZONE 'UTC','latestPlan',latest.plan
   ) ORDER BY a."admissionDate" DESC,a.id)
   FROM cloud_emr.admissions a JOIN cloud_emr.patients p ON p.hospital_id=a.hospital_id AND p.id=a."patientId"
   LEFT JOIN LATERAL (
    SELECT jsonb_build_object('source',CASE WHEN e.type='INPATIENT' AND e.cloud_round_request_id IS NOT NULL THEN 'Ward Round' ELSE 'Consultation' END,
      'recordedAt',e."createdAt" AT TIME ZONE 'UTC','lines',regexp_split_to_array(btrim(e."managementPlan"),E'\\r?\\n')) AS plan
    FROM cloud_emr.encounters e
    WHERE e.hospital_id=a.hospital_id AND e."patientId"=a."patientId" AND e.status='LOCKED'
     AND (e.id=a."encounterId" OR (e."admissionId"=a.id AND e.cloud_round_request_id IS NOT NULL))
     AND nullif(btrim(e."managementPlan"),'') IS NOT NULL
    ORDER BY (e.cloud_round_request_id IS NOT NULL) DESC,e."createdAt" DESC,e.id LIMIT 1
   ) latest ON true
   WHERE a.hospital_id=b.hospital_id AND a."wardId"=w.id AND a."bedId"=b.id AND a.status='ACTIVE'),'[]')
  ) ORDER BY b."bedNo",b.id) FROM cloud_emr.beds b WHERE b.hospital_id=w.hospital_id AND b."wardId"=w.id),'[]')
 ) ORDER BY w.name,w.id),'[]') INTO result
 FROM cloud_emr.wards w WHERE w.hospital_id=tenant AND cloud_core.assigned_ward(w.id);
 PERFORM set_config('zakatech.view','',true);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.horama_ward_board() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_ward_board() TO zak_cloud_runtime;
COMMIT;
