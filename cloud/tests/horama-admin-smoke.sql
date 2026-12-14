RESET ROLE;
SAVEPOINT horama_admin_smoke;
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
DECLARE
 room text; incident uuid; resp uuid:=gen_random_uuid(); result jsonb;
BEGIN
 PERFORM set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000001',true);
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000011',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000021',true);
 incident:=(cloud_emr.operations('incident','create','{"title":"Fictional incident","description":"Fictional details","department":"Ward","severity":"LOW"}',gen_random_uuid())->>'id')::uuid;
 BEGIN
  PERFORM cloud_emr.horama_incidents(incident);
  RAISE EXCEPTION 'Nurse could read administrator incident view';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000012',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000022',true);
 PERFORM cloud_emr.operations('incident','respond',jsonb_build_object('id',incident,'note','Fictional response'),resp);
 PERFORM cloud_emr.operations('incident','status',jsonb_build_object('id',incident,'status','RESOLVED'),gen_random_uuid());
 result:=cloud_emr.horama_incidents(incident);
 IF result #>> '{0,reportedBy,lastName}' IS DISTINCT FROM 'Nurse' OR result #>> '{0,description}' IS DISTINCT FROM 'Fictional details'
 OR result #>> '{0,status}' IS DISTINCT FROM 'RESOLVED' OR result #>> '{0,responses,0,id}' IS DISTINCT FROM resp::text
 OR result #>> '{0,responses,0,respondedBy,lastName}' IS DISTINCT FROM 'Admin' THEN RAISE EXCEPTION 'Incident projection failed';END IF;
 room:=cloud_emr.hospital_setup('room.save','{"name":"Fictional Theater","description":"Original description","active":true}',gen_random_uuid())->>'roomId';
 PERFORM cloud_emr.hospital_setup('room.save',jsonb_build_object('roomId',room,'name','Fictional Theater','active',false),gen_random_uuid());
 result:=cloud_emr.hospital_setup('list','{}',gen_random_uuid());
 IF result #>> '{rooms,0,description}' IS DISTINCT FROM 'Original description' OR result #>> '{rooms,0,active}' IS DISTINCT FROM 'false' THEN
  RAISE EXCEPTION 'Theater description or activation failed';
 END IF;
 PERFORM cloud_emr.hospital_setup('room.save',jsonb_build_object('roomId',room,'name','Fictional Theater','active',true,'description',''),gen_random_uuid());
 result:=cloud_emr.hospital_setup('list','{}',gen_random_uuid());
 IF result #>> '{rooms,0,description}' IS NOT NULL OR result #>> '{rooms,0,active}' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Theater edit did not clear description'; END IF;
 PERFORM set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000002',true);
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000013',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000023',true);
 IF cloud_emr.horama_incidents(incident) IS DISTINCT FROM '[]'::jsonb OR
  cloud_emr.hospital_setup('list','{}',gen_random_uuid())->'rooms' IS DISTINCT FROM '[]'::jsonb THEN
  RAISE EXCEPTION 'Dashboard data visible to another hospital';
 END IF;
END;
$test$;
ROLLBACK TO SAVEPOINT horama_admin_smoke;
