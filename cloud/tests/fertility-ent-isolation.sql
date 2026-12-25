-- Run as a LOGIN member of zak_horama_api after cloud/sql/134_fertility_ent.sql.
-- Fertility and ENT rows are stamped with the connection's hospital and invisible to every other hospital.
-- Uses its own fictional staff and patient, removed at the end.
\set ON_ERROR_STOP 1
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-fe-b','CIFE2','ci-fe-b@example.test','x','Bisi','Fictional','DOCTOR',now());
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-fe-a','CIFE1','ci-fe-a@example.test','x','Ada','Fictional','DOCTOR',now());
INSERT INTO cloud_emr.patients(id,"hospitalNumber","firstName","lastName",gender,dob,"registeredById","updatedAt")
 VALUES ('ci-fe-pa','CIFE-P1','Funmi','Fictional','FEMALE','1990-01-01','ci-fe-a',now());
INSERT INTO cloud_emr.fertility_couples(id,"femalePatientId","partnerName","createdById","updatedAt")
 VALUES ('ci-fert-a','ci-fe-pa','Fictional Partner','ci-fe-a',now());
INSERT INTO cloud_emr.fertility_cycles(id,"coupleId",type,"cycleStartDate","createdById","updatedAt")
 VALUES ('ci-cycle-a','ci-fert-a','IUI',now(),'ci-fe-a',now());
INSERT INTO cloud_emr.follicle_scans(id,"cycleId","rightFollicles","recordedById") VALUES ('ci-scan-a','ci-cycle-a','[18,14]','ci-fe-a');
INSERT INTO cloud_emr.audiograms(id,"patientId","rightAir","recordedById") VALUES ('ci-aud-a','ci-fe-pa','{"500":40}','ci-fe-a');
INSERT INTO cloud_emr.ent_procedures(id,"patientId",procedure,"performedById") VALUES ('ci-entp-a','ci-fe-pa','Ear syringing','ci-fe-a');
DO $$
BEGIN
 IF (SELECT hospital_id FROM cloud_emr.fertility_couples WHERE id='ci-fert-a') <> '10000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'Fertility record not stamped with hospital A'; END IF;
 IF (SELECT hospital_id FROM cloud_emr.audiograms WHERE id='ci-aud-a') <> '10000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'Audiogram not stamped with hospital A'; END IF;
 IF (SELECT count(*) FROM cloud_emr.follicle_scans) <> 1 THEN RAISE EXCEPTION 'Hospital A cannot see its scan'; END IF;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$
DECLARE n int;
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_emr.fertility_couples) OR EXISTS (SELECT 1 FROM cloud_emr.fertility_cycles) OR EXISTS (SELECT 1 FROM cloud_emr.follicle_scans)
  OR EXISTS (SELECT 1 FROM cloud_emr.audiograms) OR EXISTS (SELECT 1 FROM cloud_emr.ent_procedures) THEN RAISE EXCEPTION 'Hospital B sees hospital A fertility or ENT rows'; END IF;
 UPDATE cloud_emr.fertility_couples SET status='CLOSED' WHERE id='ci-fert-a';
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 0 THEN RAISE EXCEPTION 'Hospital B closed hospital A fertility record'; END IF;
 DELETE FROM cloud_emr.audiograms WHERE id='ci-aud-a';
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n <> 0 THEN RAISE EXCEPTION 'Hospital B deleted hospital A audiogram'; END IF;
 -- Hospital B cannot attach its records to hospital A's patient (the foreign key includes the hospital)
 BEGIN
  INSERT INTO cloud_emr.ent_assessments(id,"patientId",complaint,"recordedById") VALUES ('ci-ent-b','ci-fe-pa','x','ci-fe-b');
  RAISE EXCEPTION 'Hospital B attached an ENT record to hospital A patient';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
 -- …nor write a row stamped with hospital A
 BEGIN
  INSERT INTO cloud_emr.audiograms(hospital_id,id,"patientId","recordedById") VALUES ('10000000-0000-4000-8000-000000000001','ci-aud-b','ci-fe-pa','ci-fe-a');
  RAISE EXCEPTION 'Hospital B wrote a hospital A audiogram';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END $$;

RESET zakatech.hospital_id;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM cloud_emr.fertility_couples) OR EXISTS (SELECT 1 FROM cloud_emr.audiograms) THEN RAISE EXCEPTION 'No hospital selected must see no fertility or ENT rows'; END IF;
END $$;

SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DELETE FROM cloud_emr.follicle_scans WHERE id='ci-scan-a';
DELETE FROM cloud_emr.fertility_cycles WHERE id='ci-cycle-a';
DELETE FROM cloud_emr.fertility_couples WHERE id='ci-fert-a';
DELETE FROM cloud_emr.audiograms WHERE id='ci-aud-a';
DELETE FROM cloud_emr.ent_procedures WHERE id='ci-entp-a';
DELETE FROM cloud_emr.patients WHERE id='ci-fe-pa';
DELETE FROM cloud_emr.users WHERE id='ci-fe-a';
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DELETE FROM cloud_emr.users WHERE id='ci-fe-b';
RESET zakatech.hospital_id;
\echo PASS fertility and ENT rows are limited to their hospital
