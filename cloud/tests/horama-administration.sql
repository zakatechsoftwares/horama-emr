BEGIN;
INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES
 ('23000000-0000-4000-8000-000000000001','plan-a-test','Fictional A','ACTIVE'),
 ('23000000-0000-4000-8000-000000000002','plan-b-test','Fictional B','ACTIVE');
INSERT INTO cloud_core.identities(id,email) VALUES ('23000000-0000-4000-8000-000000000003','admin-plan@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('23000000-0000-4000-8000-000000000001','23000000-0000-4000-8000-000000000003','HOSPITAL_ADMIN');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('23000000-0000-4000-8000-000000000001','plan-admin','PLAN01','admin-plan@example.invalid','disabled','Demo','User','ADMIN',now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id)
 VALUES ('23000000-0000-4000-8000-000000000001','23000000-0000-4000-8000-000000000003','plan-admin');
SET LOCAL ROLE zak_ci_horama;
DO $$
DECLARE v jsonb; code text;
BEGIN
 PERFORM set_config('zakatech.hospital_id','23000000-0000-4000-8000-000000000001',true);
 IF cloud_core.horama_administration('other','EXPORT',NULL,NULL,false) IS NOT NULL THEN RAISE EXCEPTION 'Unlinked admin'; END IF;
 v:=cloud_core.horama_administration('plan-admin','EXPORT',NULL,NULL,false);
 IF v->>'clinicalRecordsIncluded' IS DISTINCT FROM 'false' OR v#>>'{hospital,slug}' IS DISTINCT FROM 'plan-a-test'
 OR v ?| ARRAY['users','patients','staff','credentials'] THEN RAISE EXCEPTION 'Wrong export scope'; END IF;
 BEGIN
   PERFORM cloud_core.horama_administration('plan-admin','REQUEST','Test','Test',false);
   RAISE EXCEPTION 'Confirmation required';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 v:=cloud_core.horama_administration('plan-admin','REQUEST','Test closure','Test authority',true);
 IF v->>'status' IS DISTINCT FROM 'REQUESTED' OR v->>'id' IS NULL THEN RAISE EXCEPTION 'Request failed'; END IF;
 IF cloud_core.horama_administration('plan-admin','REQUEST','Duplicate','Other',true)->>'id' IS DISTINCT FROM v->>'id'
 OR cloud_core.horama_administration('plan-admin','STATUS',NULL,NULL,false)->>'id' IS DISTINCT FROM v->>'id'
 THEN RAISE EXCEPTION 'Repeat request must reuse existing record'; END IF;
 PERFORM set_config('zakatech.hospital_id','23000000-0000-4000-8000-000000000002',true);
 IF cloud_core.horama_administration('plan-admin','EXPORT',NULL,NULL,false) IS NOT NULL
 OR cloud_core.horama_administration('plan-admin','REQUEST','Test','Test',true) IS NOT NULL THEN RAISE EXCEPTION 'Wrong hospital'; END IF;
END $$;
RESET ROLE;
DO $$
BEGIN
 IF (SELECT count(*) FROM cloud_core.hospital_export_events WHERE hospital_id='23000000-0000-4000-8000-000000000001')<>1
 OR (SELECT status FROM cloud_core.hospitals WHERE slug='plan-a-test') IS DISTINCT FROM 'ACTIVE'
 THEN RAISE EXCEPTION 'Missing audit or service interruption'; END IF;
END $$;
ROLLBACK;
