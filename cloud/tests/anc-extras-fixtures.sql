\set ON_ERROR_STOP on
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','anc-fee-a','Fictional booking fee','ANC',1500.25,true,now()),
 ('10000000-0000-4000-8000-000000000002','anc-fee-b','Fictional package fee','ANC',5000,true,now());
INSERT INTO cloud_core.anc_fee_config(hospital_id,plan,service_id) VALUES
 ('10000000-0000-4000-8000-000000000001','PAY_AS_YOU_GO','anc-fee-a'),
 ('10000000-0000-4000-8000-000000000002','ALL_INCLUSIVE','anc-fee-b');
