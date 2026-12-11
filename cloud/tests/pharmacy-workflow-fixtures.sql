\set ON_ERROR_STOP on
INSERT INTO cloud_core.identities(id,email)
 SELECT ('20000000-0000-4000-8000-0000000000'||n)::uuid,'pharmacy-'||n||'@example.invalid' FROM generate_series(61,64) n;
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role)
 SELECT CASE WHEN n=64 THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,('20000000-0000-4000-8000-0000000000'||n)::uuid,'STAFF' FROM generate_series(61,64) n;
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt")
 SELECT CASE WHEN n=64 THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,
 'pharmacy-staff-'||n,'SYN-PHARM-'||n,'pharmacy-'||n||'@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Pharmacy',
 (CASE WHEN n=63 THEN 'PHARMACY_TECH' ELSE 'PHARMACIST' END)::cloud_emr."UserRole",true,now() FROM generate_series(61,64) n;
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id)
 SELECT CASE WHEN n=64 THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,('20000000-0000-4000-8000-0000000000'||n)::uuid,'pharmacy-staff-'||n FROM generate_series(61,64) n;
INSERT INTO cloud_core.sessions(id,identity_id,expires_at)
 SELECT ('30000000-0000-4000-8000-0000000000'||n)::uuid,('20000000-0000-4000-8000-0000000000'||n)::uuid,now()+interval '1 hour' FROM generate_series(61,64) n;
INSERT INTO cloud_emr.shop_stock(hospital_id,id,"drugItemId",quantity,"updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','stock-a','drug-a',6,now()),
 ('10000000-0000-4000-8000-000000000002','stock-b','drug-b',2,now());
INSERT INTO cloud_emr.cloud_shop_lots(hospital_id,id,drug_id,batch_number,expiry_date,quantity) VALUES
 ('10000000-0000-4000-8000-000000000001','lot-a','drug-a','SYN-A',current_date+365,4),
 ('10000000-0000-4000-8000-000000000001','lot-expired','drug-a','SYN-EXPIRED',current_date-10,2),
 ('10000000-0000-4000-8000-000000000002','lot-b','drug-b','SYN-B',current_date+365,2);
