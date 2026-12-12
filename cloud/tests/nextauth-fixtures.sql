\set ON_ERROR_STOP on
-- Reviewed offline bindings, synthetic only. No production password or account.
INSERT INTO cloud_core.auth_issuers(issuer) VALUES('https://nextauth.example.invalid');
INSERT INTO cloud_core.identities(id,email) VALUES('20000000-0000-4000-8000-000000000178','synthetic-nextauth-staff@example.invalid'),('20000000-0000-4000-8000-000000000179','synthetic-nextauth-admin@gmail.com');
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-hardening-76';
 INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES(h,'20000000-0000-4000-8000-000000000178','STAFF');
 INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES(h,'synthetic-nextauth-staff','SYN-NEXTAUTH-STAFF','synthetic-nextauth-staff@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Synthetic','Staff','RECEPTIONIST',now());
 INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES(h,'20000000-0000-4000-8000-000000000178','synthetic-nextauth-staff');
 -- Use a separate synthetic hospital's native administrator mapping.
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-platform-71';
 INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES(h,'20000000-0000-4000-8000-000000000179','HOSPITAL_ADMIN');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES(h,'synthetic-nextauth-admin','SYN-NEXTAUTH-ADMIN','synthetic-nextauth-admin@gmail.com','DISABLED-NOT-A-PASSWORD-HASH','Synthetic','Admin','ADMIN',now());
 INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES(h,'20000000-0000-4000-8000-000000000179','synthetic-nextauth-admin');
END $$;
INSERT INTO cloud_core.auth_bindings(issuer,subject,identity_id) VALUES('https://nextauth.example.invalid','staff:synthetic-178','20000000-0000-4000-8000-000000000178'),('https://nextauth.example.invalid','google:123456789012345678901','20000000-0000-4000-8000-000000000179');
