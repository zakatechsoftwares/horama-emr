BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.registration_requests (
 hospital_id uuid NOT NULL,actor uuid NOT NULL,request_id uuid NOT NULL,patient_id text NOT NULL,
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[0-9a-f]{64}$'),created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,actor,request_id),
 FOREIGN KEY(hospital_id,actor) REFERENCES cloud_core.memberships(hospital_id,identity_id),
 FOREIGN KEY(hospital_id,patient_id) REFERENCES cloud_emr.patients(hospital_id,id));
ALTER TABLE cloud_core.registration_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.registration_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY front_replay_read ON cloud_core.registration_requests FOR SELECT TO zak_cloud_runtime USING(hospital_id=cloud_core.context_hospital() AND actor=cloud_core.context_identity() AND cloud_core.registration_staff() IS NOT NULL);
CREATE POLICY front_replay_write ON cloud_core.registration_requests FOR INSERT TO zak_cloud_runtime WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor=cloud_core.context_identity() AND cloud_core.registration_staff() IS NOT NULL);
REVOKE ALL ON cloud_core.registration_requests FROM PUBLIC;
GRANT SELECT,INSERT ON cloud_core.registration_requests TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.match_registration(p_first text,p_last text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 IF cloud_core.registration_staff() IS NULL THEN RAISE EXCEPTION 'Reception only' USING ERRCODE='42501';END IF;
 IF length(trim(coalesce(p_first,''))) NOT BETWEEN 1 AND 100 OR length(trim(coalesce(p_last,''))) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Both names required' USING ERRCODE='22023';END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT id,"hospitalNumber","firstName","lastName",to_char(dob,'YYYY-MM-DD') AS dob,"dobEstimated",gender FROM cloud_emr.patients WHERE hospital_id=cloud_core.context_hospital() AND lower("firstName")=lower(trim(p_first)) AND lower("lastName")=lower(trim(p_last)) ORDER BY "hospitalNumber" LIMIT 20) q);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.match_registration(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.match_registration(text,text) TO zak_cloud_runtime;
COMMIT;
