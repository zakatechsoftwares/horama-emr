-- Run as a LOGIN member of zak_horama_api after cloud/sql/134_fertility_ent.sql and cloud/tests/horama-api.sql
-- (which leaves fictional user ci-horama-a and patient ci-horama-pa in hospital A, and user ci-horama-b in B).
-- Fertility and ENT rows are stamped with the connection's hospital and invisible to every other hospital.
\set ON_ERROR_STOP 1
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.fertility_couples(id,"femalePatientId","partnerName","createdById","updatedAt")
 VALUES ('ci-fert-a','ci-horama-pa','Fictional Partner','ci-horama-a',now());
INSERT INTO cloud_emr.fertility_cycles(id,"coupleId",type,"cycleStartDate","createdById","updatedAt")
 VALUES ('ci-cycle-a','ci-fert-a','IUI',now(),'ci-horama-a',now());
INSERT INTO cloud_emr.follicle_scans(id,"cycleId","rightFollicles","recordedById") VALUES ('ci-scan-a','ci-cycle-a','[18,14]','ci-horama-a');
INSERT INTO cloud_emr.audiograms(id,"patientId","rightAir","recordedById") VALUES ('ci-aud-a','ci-horama-pa','{"500":40}','ci-horama-a');
INSERT INTO cloud_emr.ent_procedures(id,"patientId",procedure,"performedById") VALUES ('ci-entp-a','ci-horama-pa','Ear syringing','ci-horama-a');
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
  INSERT INTO cloud_emr.ent_assessments(id,"patientId",complaint,"recordedById") VALUES ('ci-ent-b','ci-horama-pa','x','ci-horama-b');
  RAISE EXCEPTION 'Hospital B attached an ENT record to hospital A patient';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
 -- …nor write a row stamped with hospital A
 BEGIN
  INSERT INTO cloud_emr.audiograms(hospital_id,id,"patientId","recordedById") VALUES ('10000000-0000-4000-8000-000000000001','ci-aud-b','ci-horama-pa','ci-horama-a');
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
RESET zakatech.hospital_id;
\echo PASS fertility and ENT rows are limited to their hospital
