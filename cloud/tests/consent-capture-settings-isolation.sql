-- Run as a LOGIN member of zak_horama_api after cloud/sql/138_consent_capture_settings.sql.
-- Each hospital has its own thumbprint switch: off until it is turned on, and invisible to others.
\set ON_ERROR_STOP 1
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-cs-a','CICS1','ci-cs-a@example.test','x','Ade','Fictional','ADMIN',now());
DO $$ BEGIN IF EXISTS (SELECT 1 FROM cloud_emr.consent_capture_settings WHERE thumbprint_enabled) THEN RAISE EXCEPTION 'Thumbprint must start switched off'; END IF; END $$;
INSERT INTO cloud_emr.consent_capture_settings(thumbprint_enabled,updated_at,"updatedById") VALUES (true,now(),'ci-cs-a')
 ON CONFLICT (hospital_id) DO UPDATE SET thumbprint_enabled=EXCLUDED.thumbprint_enabled;
DO $$
BEGIN
 IF (SELECT hospital_id FROM cloud_emr.consent_capture_settings) <> '10000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'Setting not stamped with hospital A'; END IF;
 IF (SELECT count(*) FROM cloud_emr.consent_capture_settings) <> 1 THEN RAISE EXCEPTION 'One row per hospital'; END IF;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$
DECLARE n int;
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_emr.consent_capture_settings) THEN RAISE EXCEPTION 'Hospital B sees hospital A thumbprint switch'; END IF;
 UPDATE cloud_emr.consent_capture_settings SET thumbprint_enabled=false;
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 0 THEN RAISE EXCEPTION 'Hospital B changed hospital A thumbprint switch'; END IF;
 BEGIN
  INSERT INTO cloud_emr.consent_capture_settings(hospital_id,thumbprint_enabled) VALUES ('10000000-0000-4000-8000-000000000001',false);
  RAISE EXCEPTION 'Hospital B wrote hospital A thumbprint switch';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DO $$ BEGIN IF NOT (SELECT thumbprint_enabled FROM cloud_emr.consent_capture_settings) THEN RAISE EXCEPTION 'Hospital A switch was changed by B'; END IF; END $$;
-- No DELETE grant: clean up by switching off and clearing the staff link before removing the fixture user.
UPDATE cloud_emr.consent_capture_settings SET thumbprint_enabled=false, "updatedById"=NULL;
DELETE FROM cloud_emr.users WHERE id='ci-cs-a';
