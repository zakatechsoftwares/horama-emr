-- 088: doctor's open outpatient encounters with patient identity, for the Cloud doctor screen.
-- Read-only. No new policies or grants on clinical tables; reads run under existing RLS for zak_cloud_owner.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.doctor_worklist() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE doc text:=cloud_core.clinical_actor('DOCTOR');h uuid:=cloud_core.context_hospital();
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Doctor required' USING ERRCODE='42501';END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (
  SELECT e.id AS "encounterId",e."patientId",e."visitId",p."hospitalNumber",p."firstName",p."lastName",p.gender::text AS gender,
   CASE WHEN p.dob IS NULL THEN NULL ELSE date_part('year',age((now() AT TIME ZONE 'Africa/Lagos')::date,p.dob::date))::int END AS "ageYears",
   v."queueNumber",(v."visitDate" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "visitTime",v.status::text AS "visitStatus",e.status::text AS "encounterStatus"
  FROM cloud_emr.encounters e
  JOIN cloud_emr.patients p ON p.hospital_id=e.hospital_id AND p.id=e."patientId"
  LEFT JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId"
  WHERE e.hospital_id=h AND e."doctorId"=doc AND e.status IN ('DRAFT','SUBMITTED')
  ORDER BY e."updatedAt" DESC LIMIT 100)q);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.doctor_worklist() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.doctor_worklist() TO zak_cloud_runtime;
COMMIT;
