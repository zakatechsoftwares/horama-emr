-- 152: Paystack TEST on shared Cloud staging, only for hospitals Zakatech switches on.
-- The API can only read whether its own hospital is switched on. The owner adds or removes rows.
BEGIN;
DO $$ BEGIN IF current_database() NOT IN ('zakatech_cloud_ci','zakatech_cloud_staging')
 THEN RAISE EXCEPTION 'Staging or CI only'; END IF; END $$;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_paystack_test_hospitals (
  hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),
  enabled_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  note text CHECK (note IS NULL OR length(note)<=200)
);
ALTER TABLE cloud_core.horama_paystack_test_hospitals ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_paystack_test_hospitals FORCE ROW LEVEL SECURITY;
CREATE POLICY horama_api_own ON cloud_core.horama_paystack_test_hospitals FOR SELECT TO zak_horama_api
  USING (hospital_id=cloud_core.context_hospital());
GRANT SELECT ON cloud_core.horama_paystack_test_hospitals TO zak_horama_api;
CREATE POLICY owner_manage ON cloud_core.horama_paystack_test_hospitals FOR ALL TO zak_cloud_owner USING(true) WITH CHECK(true);

-- Owner helper: switch a staging hospital on or off by its sign-in code.
CREATE FUNCTION cloud_core.set_paystack_test(code text, enabled boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid;
BEGIN
  SELECT id INTO h FROM cloud_core.hospitals WHERE slug=lower(code);
  IF h IS NULL THEN RAISE EXCEPTION 'No hospital with that code'; END IF;
  IF enabled THEN
    INSERT INTO cloud_core.horama_paystack_test_hospitals(hospital_id) VALUES (h)
      ON CONFLICT (hospital_id) DO UPDATE SET disabled_at=NULL, enabled_at=now();
  ELSE
    UPDATE cloud_core.horama_paystack_test_hospitals SET disabled_at=now() WHERE hospital_id=h;
  END IF;
  RETURN h;
END $$;
REVOKE ALL ON FUNCTION cloud_core.set_paystack_test(text,boolean) FROM PUBLIC;
COMMIT;
