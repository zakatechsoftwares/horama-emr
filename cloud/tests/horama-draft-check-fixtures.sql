-- Run as a LOGIN member of zak_horama_api, then horama-draft-check-link.sql as the owner,
-- then horama-draft-check.sql. Fictional data only.
\set ON_ERROR_STOP 1
BEGIN;
SET zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-dc-user','CIDC1','ci-dc@example.test','x','Ada','Fictional','DOCTOR',now());
INSERT INTO cloud_emr.patients(id,"hospitalNumber","firstName","lastName",gender,dob,"registeredById","updatedAt") VALUES
 ('ci-dc-pat1','CIDC-1','Fictional','Held','FEMALE','1990-01-01','ci-dc-user',now()),
 ('ci-dc-pat2','CIDC-2','Fictional','Free','FEMALE','1990-01-01','ci-dc-user',now());
INSERT INTO cloud_emr.visits(id,"patientId","queueNumber","checkedInById","updatedAt") VALUES
 ('ci-dc-visit1','ci-dc-pat1',9801,'ci-dc-user',now()),
 ('ci-dc-visit2','ci-dc-pat2',9802,'ci-dc-user',now());
INSERT INTO cloud_emr.encounters(id,"patientId","visitId","updatedAt") VALUES
 ('ci-dc-held','ci-dc-pat1','ci-dc-visit1',now()),
 ('ci-dc-free','ci-dc-pat2','ci-dc-visit2',now());
COMMIT;
RESET zakatech.hospital_id;
