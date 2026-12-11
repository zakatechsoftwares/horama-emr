\set ON_ERROR_STOP on
DO $$ BEGIN
 IF current_user <> 'zak_ci_runtime' OR EXISTS(SELECT id FROM cloud_emr.patients) THEN RAISE EXCEPTION 'candidate no-context leak'; END IF;
END $$;
BEGIN;
SELECT set_config('zakatech.hospital_id','10000000-0000-4000-8000-000000000001',true),set_config('zakatech.identity_id','20000000-0000-4000-8000-000000000099',true),set_config('zakatech.session_id','30000000-0000-4000-8000-000000000099',true);
DO $$ BEGIN
 IF (SELECT count(id) FROM cloud_emr.patients)<>1 OR NOT EXISTS(SELECT id FROM cloud_emr.patients WHERE id='candidate-a') OR EXISTS(SELECT id FROM cloud_emr.patients WHERE id='candidate-b') THEN RAISE EXCEPTION 'candidate tenant leak'; END IF;
 IF (SELECT count(id) FROM cloud_emr.encounters)<>1 THEN RAISE EXCEPTION 'encounter projection failure'; END IF;
 BEGIN PERFORM "dob" FROM cloud_emr.patients; RAISE EXCEPTION 'ungranted sensitive column exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM id FROM cloud_emr.invoices; RAISE EXCEPTION 'unreviewed module accessible'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM cloud_emr.patients WHERE id='candidate-a'; RAISE EXCEPTION 'candidate write allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
DO $$ BEGIN
 IF EXISTS(SELECT id FROM cloud_emr.patients) THEN RAISE EXCEPTION 'candidate context leak'; END IF;
END $$;
\echo [cloud-schema] PASS restricted read projection, denied other tenant, unreviewed table/column and writes, transaction cleanup
