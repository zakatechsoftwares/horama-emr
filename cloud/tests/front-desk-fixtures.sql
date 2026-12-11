\set ON_ERROR_STOP on
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','free-a','Fictional zero fee','REGISTRATION',0,true,now()),
 ('10000000-0000-4000-8000-000000000002','free-b','Fictional zero fee','REGISTRATION',0,true,now()),
 ('10000000-0000-4000-8000-000000000001','paid-a','Fictional priced service','REGISTRATION',1500,true,now()),
 ('10000000-0000-4000-8000-000000000001','inactive-a','Fictional inactive','REGISTRATION',0,false,now());
