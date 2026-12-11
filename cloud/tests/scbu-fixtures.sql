\set ON_ERROR_STOP on
INSERT INTO cloud_emr.wards(hospital_id,id,name) VALUES ('10000000-0000-4000-8000-000000000001','scbu-a','Fictional SCBU A'),('10000000-0000-4000-8000-000000000002','scbu-b','Fictional SCBU B');
INSERT INTO cloud_core.neonatal_wards(hospital_id,ward_id) VALUES ('10000000-0000-4000-8000-000000000001','scbu-a'),('10000000-0000-4000-8000-000000000002','scbu-b');
INSERT INTO cloud_emr.beds(hospital_id,id,"wardId","bedNo",status) VALUES ('10000000-0000-4000-8000-000000000001','cot-a','scbu-a','01','AVAILABLE'),('10000000-0000-4000-8000-000000000002','cot-b','scbu-b','01','AVAILABLE');
INSERT INTO cloud_core.ward_nurse_assignments(hospital_id,staff_id,ward_id) VALUES ('10000000-0000-4000-8000-000000000001','clinical-90','scbu-a'),('10000000-0000-4000-8000-000000000002','clinical-91','scbu-b');
