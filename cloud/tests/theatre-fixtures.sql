\set ON_ERROR_STOP on
INSERT INTO cloud_emr.theater_rooms(hospital_id,id,name,"isActive") VALUES
 ('10000000-0000-4000-8000-000000000001','theatre-a1','Fictional Room 1',true),
 ('10000000-0000-4000-8000-000000000001','theatre-a2','Fictional Room 2',true),
 ('10000000-0000-4000-8000-000000000002','theatre-b1','Fictional Room 1',true);
INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES
 ('10000000-0000-4000-8000-000000000001','surgery-a','Fictional Surgical Service','SURGICAL_PROCEDURE',1000,true,now()),
 ('10000000-0000-4000-8000-000000000002','surgery-b','Fictional Surgical Service','SURGICAL_PROCEDURE',1000,true,now());
INSERT INTO cloud_core.theatre_staff(hospital_id,staff_id,duty)
 SELECT '10000000-0000-4000-8000-000000000001'::uuid,staff_id,duty FROM (VALUES
 ('clinical-92','SURGEON'),('clinical-94','SURGEON'),('clinical-92','ANAESTHETIST'),('clinical-94','ANAESTHETIST'),('clinical-90','SCRUB_NURSE'),('clinical-95','CIRCULATING_NURSE')) t(staff_id,duty);
