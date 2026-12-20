-- Run as a LOGIN member of zak_horama_api after cloud/sql/135_iv_fluids.sql.
-- IV fluid records are stamped with the connection's hospital and invisible to every other hospital.
-- Uses its own fictional staff, patient, admission and prescription, removed at the end.
\set ON_ERROR_STOP 1
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-iv-b','CIIV2','ci-iv-b@example.test','x','Bayo','Fictional','NURSE',now());
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-iv-a','CIIV1','ci-iv-a@example.test','x','Ade','Fictional','NURSE',now());
INSERT INTO cloud_emr.patients(id,"hospitalNumber","firstName","lastName",gender,dob,"registeredById","updatedAt")
 VALUES ('ci-iv-pa','CIIV-P1','Tobi','Fictional','MALE','2020-01-01','ci-iv-a',now());
INSERT INTO cloud_emr.encounters(id,"patientId","updatedAt") VALUES ('ci-iv-enc','ci-iv-pa',now());
INSERT INTO cloud_emr.admissions(id,"patientId","encounterId","updatedAt") VALUES ('ci-iv-adm','ci-iv-pa','ci-iv-enc',now());
INSERT INTO cloud_emr.prescriptions(id,"encounterId","patientId","updatedAt") VALUES ('ci-iv-rx','ci-iv-enc','ci-iv-pa',now());
INSERT INTO cloud_emr.prescription_lines(id,"prescriptionId","drugName",dose,frequency,duration,quantity,route)
 VALUES ('ci-iv-line','ci-iv-rx','Fictional saline 0.9%','500 ml','over 8 h','1 day',1,'IV');
INSERT INTO cloud_emr.iv_fluid_administrations(id,"admissionId","prescriptionLineId","startedById","dropsPerMinute","volumeMl")
 VALUES ('ci-iv-run','ci-iv-adm','ci-iv-line','ci-iv-a',21,500);
DO $$
BEGIN
 IF (SELECT hospital_id FROM cloud_emr.iv_fluid_administrations WHERE id='ci-iv-run') <> '10000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'IV fluid record not stamped with hospital A'; END IF;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$
DECLARE n int;
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_emr.iv_fluid_administrations) THEN RAISE EXCEPTION 'Hospital B sees hospital A IV fluids'; END IF;
 UPDATE cloud_emr.iv_fluid_administrations SET "stoppedAt"=now() WHERE id='ci-iv-run';
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 0 THEN RAISE EXCEPTION 'Hospital B stopped hospital A IV fluid'; END IF;
 BEGIN
  INSERT INTO cloud_emr.iv_fluid_administrations(id,"admissionId","prescriptionLineId","startedById") VALUES ('ci-iv-b-run','ci-iv-adm','ci-iv-line','ci-iv-b');
  RAISE EXCEPTION 'Hospital B attached an IV fluid to hospital A admission';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO cloud_emr.iv_fluid_administrations(hospital_id,id,"admissionId","prescriptionLineId","startedById") VALUES ('10000000-0000-4000-8000-000000000001','ci-iv-b-run','ci-iv-adm','ci-iv-line','ci-iv-a');
  RAISE EXCEPTION 'Hospital B wrote a hospital A IV fluid';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;

RESET zakatech.hospital_id;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_emr.iv_fluid_administrations) THEN RAISE EXCEPTION 'No hospital selected must see no IV fluids'; END IF;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DELETE FROM cloud_emr.iv_fluid_administrations WHERE id='ci-iv-run';
DELETE FROM cloud_emr.prescription_lines WHERE id='ci-iv-line';
DELETE FROM cloud_emr.prescriptions WHERE id='ci-iv-rx';
DELETE FROM cloud_emr.admissions WHERE id='ci-iv-adm';
DELETE FROM cloud_emr.encounters WHERE id='ci-iv-enc';
DELETE FROM cloud_emr.patients WHERE id='ci-iv-pa';
DELETE FROM cloud_emr.users WHERE id='ci-iv-a';
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DELETE FROM cloud_emr.users WHERE id='ci-iv-b';
RESET zakatech.hospital_id;
\echo PASS IV fluid records are limited to their hospital
