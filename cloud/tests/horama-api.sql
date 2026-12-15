-- Run as a LOGIN member of zak_horama_api (the Enterprise server running in Cloud mode).
-- Checks that one hospital's server connection can neither see nor change another hospital's rows,
-- that new rows are stamped with the connection's hospital, and that a connection without a hospital sees nothing.
\set ON_ERROR_STOP 1
DO $$
BEGIN
 IF (SELECT count(*) FROM cloud_emr.users) <> 0 THEN RAISE EXCEPTION 'No hospital selected must see no users'; END IF;
 IF (SELECT id FROM cloud_core.horama_hospital('fictional-a')) <> '10000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'Hospital code lookup failed'; END IF;
 IF EXISTS (SELECT 1 FROM cloud_core.horama_hospital('Not A Code')) THEN RAISE EXCEPTION 'Malformed hospital code accepted'; END IF;
 IF (SELECT count(*) FROM cloud_core.horama_active_hospitals()) < 2 THEN RAISE EXCEPTION 'Active hospital list too short'; END IF;
 BEGIN
  PERFORM 1 FROM cloud_core.hospitals;
  RAISE EXCEPTION 'Direct hospital table read was allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-horama-a','CIH1','ci-horama@example.test','x','Ada','Fictional','DOCTOR',now());
INSERT INTO cloud_emr.patients(id,"hospitalNumber","firstName","lastName",gender,dob,"registeredById","updatedAt")
 VALUES ('ci-horama-pa','CIH-P1','Pat','Fictional','FEMALE','1990-01-01','ci-horama-a',now());
DO $$
BEGIN
 IF (SELECT hospital_id FROM cloud_emr.patients WHERE id='ci-horama-pa') <> '10000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'New row not stamped with hospital A'; END IF;
 IF (cloud_core.horama_branding()->>'code') <> 'fictional-a' THEN RAISE EXCEPTION 'Branding not for hospital A'; END IF;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
-- The same staff ID and email are allowed in another hospital.
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-horama-b','CIH1','ci-horama@example.test','x','Bo','Fictional','DOCTOR',now());
DO $$
DECLARE n int;
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_emr.patients WHERE id='ci-horama-pa') THEN RAISE EXCEPTION 'Hospital B sees hospital A patient'; END IF;
 IF EXISTS (SELECT 1 FROM cloud_emr.users WHERE id='ci-horama-a') THEN RAISE EXCEPTION 'Hospital B sees hospital A user'; END IF;
 UPDATE cloud_emr.patients SET "firstName"='changed' WHERE id='ci-horama-pa';
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 0 THEN RAISE EXCEPTION 'Hospital B changed hospital A patient'; END IF;
 DELETE FROM cloud_emr.users WHERE id='ci-horama-a';
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 0 THEN RAISE EXCEPTION 'Hospital B deleted hospital A user'; END IF;
 BEGIN
  INSERT INTO cloud_emr.patients(hospital_id,id,"hospitalNumber","firstName","lastName",gender,dob,"registeredById","updatedAt")
   VALUES ('10000000-0000-4000-8000-000000000001','ci-horama-px','CIH-P2','X','Fictional','MALE','1990-01-01','ci-horama-a',now());
  RAISE EXCEPTION 'Hospital B inserted into hospital A';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 IF (cloud_core.horama_branding()->>'code') <> 'fictional-b' THEN RAISE EXCEPTION 'Branding not for hospital B'; END IF;
END $$;

-- Upsert keys used by the Enterprise server exist as single-column unique indexes.
DO $$
BEGIN
 IF (SELECT count(*) FROM pg_indexes WHERE schemaname='cloud_emr' AND indexname = ANY(ARRAY['horama_discount_requests_invoice','horama_part_payment_requests_invoice','horama_exemption_requests_invoice','horama_ward_clearance_requests_invoice','horama_anc_medical_history_booking','horama_anc_primary_assessments_booking','horama_anc_pelvic_assessments_booking','horama_vital_signs_visit','horama_store_stock_drug','horama_shop_stock_drug','horama_duty_rosters_user_date'])) <> 11 THEN RAISE EXCEPTION 'Missing Horama upsert indexes'; END IF;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
INSERT INTO cloud_emr.patients(id,"hospitalNumber","firstName","lastName",gender,dob,"registeredById","updatedAt")
 VALUES ('ci-horama-pb','CIH-B1','Bo','Fictional','MALE','1992-01-01','ci-horama-b',now());
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_emr.patients WHERE id='ci-horama-pb') OR EXISTS (SELECT 1 FROM cloud_emr.users WHERE id='ci-horama-b') THEN RAISE EXCEPTION 'A sees B'; END IF;
 UPDATE cloud_emr.patients SET "firstName"='changed' WHERE id='ci-horama-pb';
 IF FOUND THEN RAISE EXCEPTION 'A changed B patient'; END IF;
 IF NOT EXISTS (SELECT 1 FROM cloud_emr.patients WHERE id='ci-horama-pa' AND "firstName"='Pat') THEN RAISE EXCEPTION 'A patient missing'; END IF;
END $$;
DELETE FROM cloud_emr.patients WHERE id='ci-horama-pa';
DELETE FROM cloud_emr.users WHERE id='ci-horama-a';
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM cloud_emr.patients WHERE id='ci-horama-pb' AND "firstName"='Bo') THEN RAISE EXCEPTION 'B patient missing'; END IF;
END $$;
DELETE FROM cloud_emr.patients WHERE id='ci-horama-pb';
DELETE FROM cloud_emr.users WHERE id='ci-horama-b';
RESET zakatech.hospital_id;
SELECT 'PASS Enterprise server hospital isolation';
