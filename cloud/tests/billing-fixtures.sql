\set ON_ERROR_STOP on
INSERT INTO cloud_core.identities(id,email) VALUES ('20000000-0000-4000-8000-000000000086','cashier-a@example.invalid'),('20000000-0000-4000-8000-000000000087','cashier-b@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000086','STAFF'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000087','STAFF');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','cashier-a','SYN-CASH','cashier-a@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Cashier','CASHIER',true,now()),
 ('10000000-0000-4000-8000-000000000002','cashier-b','SYN-CASH','cashier-b@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Cashier','CASHIER',true,now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES
 ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000086','cashier-a'),
 ('10000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000087','cashier-b');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) SELECT ('30000000-0000-4000-8000-0000000000'||n)::uuid,('20000000-0000-4000-8000-0000000000'||n)::uuid,now()+interval '1 hour' FROM generate_series(86,87) n;
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000002','paid-b','Fictional priced service','REGISTRATION',2500.75,true,now());
