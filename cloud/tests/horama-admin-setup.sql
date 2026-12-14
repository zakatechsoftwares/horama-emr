-- Run as a LOGIN member of zak_horama_api. A set-up link belongs to one hospital and works once.
\set ON_ERROR_STOP 1
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-setup-admin','CIS1','ci-setup-admin@example.test','DISABLED-NOT-A-PASSWORD-HASH','Ada','Fictional','ADMIN',now());
INSERT INTO cloud_core.horama_admin_setup(user_id,token_hash,expires_at)
 VALUES ('ci-setup-admin',repeat('a',64),now()+interval '1 hour');
DO $$
BEGIN
 IF (SELECT hospital_id FROM cloud_core.horama_admin_setup WHERE token_hash=repeat('a',64)) <> '10000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'Link not stamped with hospital A'; END IF;
 BEGIN
  INSERT INTO cloud_core.horama_admin_setup(user_id,token_hash,expires_at) VALUES ('ci-setup-admin',repeat('b',64),now()+interval '48 hours');
  RAISE EXCEPTION 'A link longer than 24 hours was accepted';
 EXCEPTION WHEN check_violation THEN NULL;
 END;
END $$;
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$
DECLARE n int;
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_core.horama_admin_setup) THEN RAISE EXCEPTION 'Hospital B sees hospital A set-up links'; END IF;
 UPDATE cloud_core.horama_admin_setup SET used_at=now() WHERE token_hash=repeat('a',64) AND used_at IS NULL;
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 0 THEN RAISE EXCEPTION 'Hospital B used hospital A link'; END IF;
 BEGIN
  INSERT INTO cloud_core.horama_admin_setup(hospital_id,user_id,token_hash,expires_at) VALUES ('10000000-0000-4000-8000-000000000001','ci-setup-admin',repeat('c',64),now()+interval '1 hour');
  RAISE EXCEPTION 'Hospital B created a link in hospital A';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DO $$
DECLARE n int;
BEGIN
 UPDATE cloud_core.horama_admin_setup SET used_at=now() WHERE token_hash=repeat('a',64) AND used_at IS NULL AND expires_at>now();
 GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'Valid link not usable'; END IF;
 UPDATE cloud_core.horama_admin_setup SET used_at=now() WHERE token_hash=repeat('a',64) AND used_at IS NULL AND expires_at>now();
 GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'Link worked twice'; END IF;
 BEGIN
  DELETE FROM cloud_core.horama_admin_setup;
  RAISE EXCEPTION 'Set-up links can be deleted';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;
DELETE FROM cloud_emr.users WHERE id='ci-setup-admin';
RESET zakatech.hospital_id;
SELECT 'PASS first administrator set-up links';
