-- 093: keep the 089 lab/pharmacy patient-name policies cheap. Their EXISTS subqueries on RLS-protected order tables
-- were expanded into every patient query plan (about 15x slower clinical workspace reads). The same checks now run in
-- non-inlined helper functions, evaluated only after the once-per-query role check passes.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.lab_queue_patient(p_patient text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM cloud_emr.investigations i WHERE i.hospital_id=cloud_core.context_hospital() AND i."patientId"=p_patient AND i.cloud_request_id IS NOT NULL AND i.status IN ('PENDING','IN_PROGRESS','PARTIAL'));
END $$;
CREATE FUNCTION cloud_emr.pharmacy_queue_patient(p_patient text) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 RETURN EXISTS(SELECT 1 FROM cloud_emr.prescriptions p WHERE p.hospital_id=cloud_core.context_hospital() AND p."patientId"=p_patient AND p.cloud_request_id IS NOT NULL AND p.status IN ('PENDING','PARTIAL'));
END $$;
REVOKE ALL ON FUNCTION cloud_emr.lab_queue_patient(text),cloud_emr.pharmacy_queue_patient(text) FROM PUBLIC;
ALTER POLICY lab_queue_patient_read ON cloud_emr.patients USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT cloud_core.lab_actor('LAB')) IS NOT NULL AND cloud_emr.lab_queue_patient(id));
ALTER POLICY pharmacy_queue_patient_read ON cloud_emr.patients USING(hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT cloud_core.pharmacy_actor()) IS NOT NULL AND cloud_emr.pharmacy_queue_patient(id));
COMMIT;
