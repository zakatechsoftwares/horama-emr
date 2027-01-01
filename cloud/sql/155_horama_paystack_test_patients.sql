-- 155: review findings C1 and C4 (staging and CI only).
-- C1: a Paystack TEST payment may only settle a bill of a patient an administrator has marked as a fictional
--     test patient, and only a bill created after the mark. Enabling a hospital is no longer enough.
-- C4: first authenticator enrolment checks, inside the database, that the actor is an active administrator.
BEGIN;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Staging or CI only'; END IF; END $$;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_paystack_test_patients (
  hospital_id uuid NOT NULL DEFAULT cloud_core.context_hospital(),
  patient_id text NOT NULL,
  marked_by text NOT NULL,
  marked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (hospital_id, patient_id),
  FOREIGN KEY (hospital_id, patient_id) REFERENCES cloud_emr.patients(hospital_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (hospital_id, marked_by) REFERENCES cloud_emr.users(hospital_id, id)
);
ALTER TABLE cloud_core.horama_paystack_test_patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_paystack_test_patients FORCE ROW LEVEL SECURITY;
CREATE POLICY api_own ON cloud_core.horama_paystack_test_patients FOR SELECT TO zak_horama_api
  USING (hospital_id = cloud_core.context_hospital());
-- Marking is allowed only in a hospital that Zakatech switched on, and never removes or edits a mark.
CREATE POLICY api_mark ON cloud_core.horama_paystack_test_patients FOR INSERT TO zak_horama_api
  WITH CHECK (hospital_id = cloud_core.context_hospital() AND (current_database() = 'zakatech_cloud_ci' OR EXISTS (
    SELECT 1 FROM cloud_core.horama_paystack_test_hospitals t WHERE t.hospital_id = cloud_core.context_hospital() AND t.disabled_at IS NULL)));
GRANT SELECT, INSERT ON cloud_core.horama_paystack_test_patients TO zak_horama_api;

CREATE OR REPLACE FUNCTION cloud_core.enroll_first_merchant_factor(actor text,factor_binding text,cipher text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE h uuid:=cloud_core.context_hospital();
BEGIN
 IF h IS NULL OR current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_staging') THEN RETURN false; END IF;
 IF current_database()='zakatech_cloud_staging' AND NOT EXISTS(
   SELECT 1 FROM cloud_core.horama_paystack_test_hospitals WHERE hospital_id=h AND disabled_at IS NULL) THEN RETURN false; END IF;
 -- The actor must be an active administrator or proprietor of this hospital.
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.users u WHERE u.hospital_id=h AND u.id=actor AND u."isActive" AND u.role::text IN ('ADMIN','PROPRIETOR')) THEN RETURN false; END IF;
 IF length(factor_binding)<>64 OR cipher NOT LIKE 'v2.%' OR length(cipher)>2048 THEN RETURN false; END IF;
 INSERT INTO cloud_core.merchant_factors(hospital_id,actor_id,binding,ciphertext) VALUES(h,actor,factor_binding,cipher);
 RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION cloud_core.enroll_first_merchant_factor(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.enroll_first_merchant_factor(text,text,text) TO zak_horama_api;
COMMIT;
