-- Run as a LOGIN member of zak_horama_api after horama-draft-check-fixtures.sql.
-- The draft check names only the given drafts a Cloud-only record holds, in the current hospital.
\set ON_ERROR_STOP 1
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DO $$
DECLARE got text[];
BEGIN
 SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO got
   FROM cloud_core.horama_encounters_held(ARRAY['ci-dc-held','ci-dc-free','ci-dc-missing']) x;
 IF got <> ARRAY['ci-dc-held'] THEN RAISE EXCEPTION 'Draft check returned %', got; END IF;
 IF coalesce(current_setting('zakatech.view', true), '') <> '' THEN RAISE EXCEPTION 'View flag left set'; END IF;
 BEGIN
  PERFORM 1 FROM cloud_emr.external_imaging;
  RAISE EXCEPTION 'Enterprise server can read a Cloud-only table';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 -- Deleting the held draft still fails (the check is what lets the clean-up skip it) ...
 BEGIN
  DELETE FROM cloud_emr.encounters WHERE id = 'ci-dc-held';
  RAISE EXCEPTION 'Held draft was deletable';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
END $$;
-- ... and the free one can go.
DELETE FROM cloud_emr.encounters WHERE id = 'ci-dc-free';
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_core.horama_encounters_held(ARRAY['ci-dc-held'])) THEN
  RAISE EXCEPTION 'Hospital B learns about hospital A drafts';
 END IF;
END $$;
RESET zakatech.hospital_id;
SELECT 'PASS draft clean-up skips drafts a Cloud-only record still uses';
