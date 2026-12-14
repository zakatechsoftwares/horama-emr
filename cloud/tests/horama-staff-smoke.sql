RESET ROLE;
SAVEPOINT horama_staff_smoke;
INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-operations-one','Operations fixture one','ACTIVE'),
 ('a1100000-0000-4000-8000-000000000002','qa-operations-two','Operations fixture two','ACTIVE');
INSERT INTO cloud_core.identities(id,email) VALUES
 ('a1100000-0000-4000-8000-000000000011','qa-operations-nurse@example.invalid'),
 ('a1100000-0000-4000-8000-000000000012','qa-operations-admin@example.invalid'),
 ('a1100000-0000-4000-8000-000000000013','qa-operations-other@example.invalid');
INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000011','NURSE'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000012','HOSPITAL_ADMIN'),
 ('a1100000-0000-4000-8000-000000000002','a1100000-0000-4000-8000-000000000013','HOSPITAL_ADMIN');
INSERT INTO cloud_core.sessions(id,identity_id,expires_at) VALUES
 ('a1100000-0000-4000-8000-000000000021','a1100000-0000-4000-8000-000000000011',now()+interval '5 minutes'),
 ('a1100000-0000-4000-8000-000000000022','a1100000-0000-4000-8000-000000000012',now()+interval '5 minutes'),
 ('a1100000-0000-4000-8000-000000000023','a1100000-0000-4000-8000-000000000013',now()+interval '5 minutes');
INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-ops-nurse','QA-OPS-NURSE','qa-operations-nurse@example.invalid','NO-LOGIN','QA','Nurse','NURSE',now()),
 ('a1100000-0000-4000-8000-000000000001','qa-ops-admin','QA-OPS-ADMIN','qa-operations-admin@example.invalid','NO-LOGIN','QA','Admin','ADMIN',now()),
 ('a1100000-0000-4000-8000-000000000002','qa-ops-other','QA-OPS-OTHER','qa-operations-other@example.invalid','NO-LOGIN','QA','Other','ADMIN',now());
INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000011','qa-ops-nurse'),
 ('a1100000-0000-4000-8000-000000000001','a1100000-0000-4000-8000-000000000012','qa-ops-admin'),
 ('a1100000-0000-4000-8000-000000000002','a1100000-0000-4000-8000-000000000013','qa-ops-other');
INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES
 ('a1100000-0000-4000-8000-000000000001','qa-ops-audit','qa-ops-nurse','TRIAGE_RECORDED','VitalSigns','fictional');
SET LOCAL ROLE zak_cloud_runtime;
DO $test$
DECLARE report uuid; result jsonb; service text; handover text; ward text;
BEGIN
 PERFORM set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000001',true);
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000012',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000022',true);
 service:=cloud_emr.hospital_setup('service.save','{"name":"Fictional service","code":"FAKE","description":"Fictional description","category":"CONSULTATION","price":"10.00","active":true}',gen_random_uuid())->>'serviceId';
 PERFORM cloud_emr.hospital_setup('service.save',jsonb_build_object('serviceId',service,'name','Fictional service','category','CONSULTATION','price','10.00','active',false),gen_random_uuid());
 result:=cloud_emr.hospital_setup('list','{}',gen_random_uuid());
 IF result #>> '{services,0,code}' IS DISTINCT FROM 'FAKE' OR result #>> '{services,0,description}' IS DISTINCT FROM 'Fictional description'
  OR result #>> '{services,0,active}' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Service metadata failed'; END IF;
 ward:=cloud_emr.hospital_setup('ward.create','{"name":"Fictional Ward"}',gen_random_uuid())->>'wardId';
 report:=(cloud_emr.operations('incident','create','{"title":"Restricted incident","description":"Fictional details","department":"Ward","severity":"LOW"}',gen_random_uuid())->>'id')::uuid;
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000011',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000021',true);
 IF cloud_emr.horama_incidents(report,true) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Staff could see someone else’s incident'; END IF;
 IF cloud_emr.horama_ward_names() #>> '{0,id}' IS DISTINCT FROM ward THEN RAISE EXCEPTION 'Ward projection unavailable'; END IF;
 report:=(cloud_emr.operations('incident','create','{"title":"My incident","description":"Fictional details","department":"Ward","severity":"LOW"}',gen_random_uuid())->>'id')::uuid;
 IF cloud_emr.horama_incidents(report,true) #>> '{0,reportedBy,lastName}' IS DISTINCT FROM 'Nurse' THEN RAISE EXCEPTION 'Staff incident unavailable'; END IF;
 handover:=cloud_emr.staff_office('handover.submit','{"department":"Ward","notes":"Fictional handover","shift":"MORNING"}',gen_random_uuid())->>'handoverId';
 result:=cloud_emr.staff_office('handover.list','{}',gen_random_uuid());
 IF result #>> '{0,handoverId}' IS DISTINCT FROM handover OR result #>> '{0,submittedByStaff,lastName}' IS DISTINCT FROM 'Nurse' OR result #>> '{0,mine}' IS DISTINCT FROM 'true' THEN
  RAISE EXCEPTION 'Handover projection failed';
 END IF;
 PERFORM set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000002',true);
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000013',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000023',true);
 IF cloud_emr.horama_incidents(report,false) IS DISTINCT FROM '[]'::jsonb OR cloud_emr.horama_ward_names() IS DISTINCT FROM '[]'::jsonb
 OR cloud_emr.staff_office('handover.list','{}',gen_random_uuid()) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Data crossed hospital boundaries'; END IF;
END;
$test$;
ROLLBACK TO SAVEPOINT horama_staff_smoke;
