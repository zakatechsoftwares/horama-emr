\set ON_ERROR_STOP on
-- Synthetic staff and session fixtures, installed by disposable schema administrator.
INSERT INTO cloud_core.identities(id,email) VALUES
 ('20000000-0000-4000-8000-000000000081','registration-a@example.invalid'),
 ('20000000-0000-4000-8000-000000000082','registration-b@example.invalid'),
 ('20000000-0000-4000-8000-000000000083','registration-unlinked@example.invalid'),
 ('20000000-0000-4000-8000-000000000084','registration-inactive@example.invalid'),
 ('20000000-0000-4000-8000-000000000085','registration-wrong-role@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000081','STAFF'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000082','HOSPITAL_ADMIN'),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000083','STAFF'),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000084','STAFF'),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000085','STAFF');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','registration-a','SYN-01','registration-a@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','A','RECEPTIONIST',true,now()),
 ('10000000-0000-4000-8000-000000000002','registration-b','SYN-01','registration-b@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','B','ADMIN',true,now()),
 ('10000000-0000-4000-8000-000000000001','registration-inactive','SYN-02','registration-inactive@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Inactive','RECEPTIONIST',false,now()),
 ('10000000-0000-4000-8000-000000000001','registration-wrong-role','SYN-03','registration-wrong-role@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Wrong Role','CASHIER',true,now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000081','registration-a'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000082','registration-b'),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000084','registration-inactive'),
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000085','registration-wrong-role');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at)
SELECT ('30000000-0000-4000-8000-0000000000'||n)::uuid,('20000000-0000-4000-8000-0000000000'||n)::uuid,now()+interval '1 hour' FROM generate_series(81,85) n;
