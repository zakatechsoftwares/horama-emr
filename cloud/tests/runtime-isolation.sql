\set ON_ERROR_STOP on
-- Execute as genuine non-owner runtime login, not postgres.
DO $$ BEGIN
 IF current_user <> 'zak_ci_runtime' OR pg_has_role(current_user,'zak_cloud_control','MEMBER') OR pg_has_role(current_user,'zak_cloud_owner','MEMBER') THEN RAISE EXCEPTION 'unsafe runtime role'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) THEN RAISE EXCEPTION 'elevated runtime privileges'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='cloud_core' AND c.relkind='r' AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity)) THEN RAISE EXCEPTION 'missing forced RLS'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals) OR EXISTS(SELECT 1 FROM cloud_core.subscriptions) OR EXISTS(SELECT 1 FROM cloud_core.hospital_settings) THEN RAISE EXCEPTION 'missing context leaks rows'; END IF;
END $$;
\echo [cloud] PASS non-owner runtime role, forced RLS and no-context denial
BEGIN;
SELECT set_config('zakatech.hospital_id','10000000-0000-4000-8000-000000000001',true),set_config('zakatech.identity_id','20000000-0000-4000-8000-000000000001',true);
DO $$
DECLARE n integer;
BEGIN
 IF (SELECT count(*) FROM cloud_core.hospitals)<>1 OR (SELECT count(*) FROM cloud_core.memberships)<>1 OR (SELECT count(*) FROM cloud_core.subscriptions)<>1 THEN RAISE EXCEPTION 'unexpected tenant visibility'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.hospital_settings WHERE hospital_id='10000000-0000-4000-8000-000000000002') THEN RAISE EXCEPTION 'cross-tenant read'; END IF;
 UPDATE cloud_core.hospital_settings SET setting_value='Synthetic A updated' WHERE setting_key='HOSPITAL_NAME';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RAISE EXCEPTION 'unexpected update scope'; END IF;
 BEGIN
 INSERT INTO cloud_core.hospital_settings VALUES ('10000000-0000-4000-8000-000000000002','HOSPITAL_PHONE','fictional');
 RAISE EXCEPTION 'cross-tenant write accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
 UPDATE cloud_core.subscriptions SET status='ACTIVE';
 RAISE EXCEPTION 'tenant modified subscription';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
 UPDATE cloud_core.memberships SET role='HOSPITAL_ADMIN';
 RAISE EXCEPTION 'membership modification accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
 PERFORM email FROM cloud_core.identities;
 RAISE EXCEPTION 'identity email exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
COMMIT;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals) OR EXISTS(SELECT 1 FROM cloud_core.hospital_settings) THEN RAISE EXCEPTION 'context leaked after commit'; END IF;
END $$;
\echo [cloud] PASS tenant A isolation, authorized write, denied billing/membership changes and context cleanup
BEGIN;
SELECT set_config('zakatech.hospital_id','10000000-0000-4000-8000-000000000002',true),set_config('zakatech.identity_id','20000000-0000-4000-8000-000000000001',true);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals) OR EXISTS(SELECT 1 FROM cloud_core.subscriptions) OR EXISTS(SELECT 1 FROM cloud_core.hospital_settings) THEN RAISE EXCEPTION 'unassigned hospital accessible'; END IF;
END $$;
ROLLBACK;
BEGIN;
SELECT set_config('zakatech.hospital_id','10000000-0000-4000-8000-000000000002',true),set_config('zakatech.identity_id','20000000-0000-4000-8000-000000000002',true);
DO $$ BEGIN
 IF (SELECT setting_value FROM cloud_core.hospital_settings WHERE setting_key='HOSPITAL_NAME') IS DISTINCT FROM 'Fictional Hospital B' THEN RAISE EXCEPTION 'hospital B modified or inaccessible'; END IF;
 IF (SELECT count(*) FROM cloud_core.subscriptions)<>1 THEN RAISE EXCEPTION 'hospital B subscription missing'; END IF;
END $$;
ROLLBACK;
\echo [cloud] PASS unauthorized hospital switch denied and hospital B unaffected
BEGIN;
SELECT set_config('zakatech.hospital_id','10000000-0000-4000-8000-000000000001',true),set_config('zakatech.identity_id','20000000-0000-4000-8000-000000000003',true);
DO $$ DECLARE n integer; BEGIN
 IF (SELECT count(*) FROM cloud_core.hospital_settings)<>1 THEN RAISE EXCEPTION 'staff read failed'; END IF;
 UPDATE cloud_core.hospital_settings SET setting_value='Unauthorized';
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>0 THEN RAISE EXCEPTION 'staff update accepted'; END IF;
 BEGIN
 INSERT INTO cloud_core.hospital_settings VALUES ('10000000-0000-4000-8000-000000000001','HOSPITAL_PHONE','fictional');
 RAISE EXCEPTION 'staff insert accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
ROLLBACK;
\echo [cloud] PASS ordinary staff read-only settings
