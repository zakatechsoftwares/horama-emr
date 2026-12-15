\set ON_ERROR_STOP on
INSERT INTO cloud_core.identities(id,email)
 SELECT ('20000000-0000-4000-8000-0000000000'||n)::uuid,'clinical-'||n||'@example.invalid' FROM generate_series(90,94) n;
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role)
 SELECT CASE WHEN n IN(91,93) THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,
 ('20000000-0000-4000-8000-0000000000'||n)::uuid,CASE WHEN n IN(90,91) THEN 'NURSE' ELSE 'CLINICIAN' END FROM generate_series(90,94) n;
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt")
 SELECT CASE WHEN n IN(91,93) THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,
 'clinical-'||n,'SYN-CLIN-'||n,'clinical-'||n||'@example.invalid','DISABLED-NOT-A-PASSWORD-HASH','Fictional','Clinician',
 (CASE WHEN n IN(90,91) THEN 'NURSE' ELSE 'DOCTOR' END)::cloud_emr."UserRole",true,now() FROM generate_series(90,94) n;
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id)
 SELECT CASE WHEN n IN(91,93) THEN '10000000-0000-4000-8000-000000000002'::uuid ELSE '10000000-0000-4000-8000-000000000001'::uuid END,('20000000-0000-4000-8000-0000000000'||n)::uuid,'clinical-'||n FROM generate_series(90,94) n;
INSERT INTO cloud_core.sessions(id,identity_id,expires_at)
 SELECT ('30000000-0000-4000-8000-0000000000'||n)::uuid,('20000000-0000-4000-8000-0000000000'||n)::uuid,now()+interval '1 hour' FROM generate_series(90,94) n;
