\set ON_ERROR_STOP on
INSERT INTO cloud_emr.wards(hospital_id,id,name) VALUES
 ('10000000-0000-4000-8000-000000000001','ward-a','Fictional Medical Ward'),
 ('10000000-0000-4000-8000-000000000001','ward-other','Fictional Surgical Ward'),
 ('10000000-0000-4000-8000-000000000002','ward-b','Fictional Medical Ward');
INSERT INTO cloud_emr.beds(hospital_id,id,"wardId","bedNo",status) VALUES
 ('10000000-0000-4000-8000-000000000001','bed-a1','ward-a','01','AVAILABLE'),
 ('10000000-0000-4000-8000-000000000001','bed-a2','ward-a','02','AVAILABLE'),
 ('10000000-0000-4000-8000-000000000001','bed-maint','ward-a','03','MAINTENANCE'),
 ('10000000-0000-4000-8000-000000000001','bed-other','ward-other','01','AVAILABLE'),
 ('10000000-0000-4000-8000-000000000002','bed-b1','ward-b','01','AVAILABLE');
INSERT INTO cloud_core.ward_nurse_assignments(hospital_id,staff_id,ward_id) VALUES
 ('10000000-0000-4000-8000-000000000001','clinical-90','ward-a'),
 ('10000000-0000-4000-8000-000000000002','clinical-91','ward-b');
