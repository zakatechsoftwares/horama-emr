\set ON_ERROR_STOP on
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','consult-a','Fictional Consultation A','CONSULTATION',500.50,true,now()),
 ('10000000-0000-4000-8000-000000000002','consult-b','Fictional Consultation B','CONSULTATION',1000,true,now());
