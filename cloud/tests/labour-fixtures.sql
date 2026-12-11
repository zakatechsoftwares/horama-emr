\set ON_ERROR_STOP on
INSERT INTO cloud_emr.wards(hospital_id,id,name) VALUES
 ('10000000-0000-4000-8000-000000000001','maternity-a','Fictional Maternity A'),
 ('10000000-0000-4000-8000-000000000002','maternity-b','Fictional Maternity B');
INSERT INTO cloud_emr.beds(hospital_id,id,"wardId","bedNo",status) VALUES
 ('10000000-0000-4000-8000-000000000001','maternity-bed-a','maternity-a','01','AVAILABLE'),
 ('10000000-0000-4000-8000-000000000002','maternity-bed-b','maternity-b','01','AVAILABLE');
INSERT INTO cloud_core.ward_nurse_assignments(hospital_id,staff_id,ward_id) VALUES
 ('10000000-0000-4000-8000-000000000001','clinical-90','maternity-a'),
 ('10000000-0000-4000-8000-000000000002','clinical-91','maternity-b');
INSERT INTO cloud_core.maternity_wards(hospital_id,ward_id) VALUES
 ('10000000-0000-4000-8000-000000000001','maternity-a'),
 ('10000000-0000-4000-8000-000000000002','maternity-b');
