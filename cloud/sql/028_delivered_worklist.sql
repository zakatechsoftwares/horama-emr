BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.delivered_labour_worklist() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE result jsonb; doc text:=cloud_core.clinical_actor('DOCTOR');
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO result FROM (SELECT id,"ancBookingId","admissionId" FROM cloud_emr.labour_records WHERE hospital_id=cloud_core.context_hospital() AND status='DELIVERED' AND "attendingDoctorId"=doc ORDER BY "deliveryTime" DESC,id LIMIT 100) q;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.delivered_labour_worklist() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.delivered_labour_worklist() TO zak_cloud_runtime;
COMMIT;
