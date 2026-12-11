\set ON_ERROR_STOP on
INSERT INTO cloud_core.identities(id,email) VALUES ('20000000-0000-4000-8000-000000000095','receiving-nurse@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000095','NURSE');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt") VALUES ('10000000-0000-4000-8000-000000000001','clinical-95','SYN-CLIN-95','receiving-nurse@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Receiving Nurse','NURSE',true,now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000095','clinical-95');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES ('30000000-0000-4000-8000-000000000095','20000000-0000-4000-8000-000000000095',now()+interval '1 hour');
INSERT INTO cloud_core.ward_nurse_assignments(hospital_id,staff_id,ward_id) VALUES ('10000000-0000-4000-8000-000000000001','clinical-95','ward-other');
