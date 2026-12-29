-- 153: an administrator sets up their own first payment authenticator inside the app (staging and CI).
-- Only when they have none. Replacing or removing one stays with the owner tool.
BEGIN;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Staging or CI only'; END IF; END $$;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY factor_first_enroll ON cloud_core.merchant_factors FOR INSERT TO zak_cloud_owner
 WITH CHECK(hospital_id=cloud_core.context_hospital());
CREATE FUNCTION cloud_core.enroll_first_merchant_factor(actor text,factor_binding text,cipher text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE h uuid:=cloud_core.context_hospital();
BEGIN
 IF h IS NULL OR current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_staging') THEN RETURN false; END IF;
 IF current_database()='zakatech_cloud_staging' AND NOT EXISTS(
   SELECT 1 FROM cloud_core.horama_paystack_test_hospitals WHERE hospital_id=h AND disabled_at IS NULL) THEN RETURN false; END IF;
 IF length(factor_binding)<>64 OR cipher NOT LIKE 'v2.%' OR length(cipher)>2048 THEN RETURN false; END IF;
 INSERT INTO cloud_core.merchant_factors(hospital_id,actor_id,binding,ciphertext) VALUES(h,actor,factor_binding,cipher);
 RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION cloud_core.enroll_first_merchant_factor(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.enroll_first_merchant_factor(text,text,text) TO zak_horama_api;
COMMIT;
