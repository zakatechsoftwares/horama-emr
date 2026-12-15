\set ON_ERROR_STOP on
INSERT INTO cloud_core.identities(id,email) VALUES('20000000-0000-4000-8000-000000000096','hmo-admin-a@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000096','HOSPITAL_ADMIN');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt") VALUES('10000000-0000-4000-8000-000000000001','hmo-admin-a','SYN-HMO-ADMIN','hmo-admin-a@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Administrator','ADMIN',true,now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000096','hmo-admin-a');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES('30000000-0000-4000-8000-000000000096','20000000-0000-4000-8000-000000000096',now()+interval '1 hour');
