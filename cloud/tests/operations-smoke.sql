-- Run after the migration in the same transaction. All fixture writes are rolled back.
RESET ROLE;
SAVEPOINT operations_smoke;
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
 r uuid; i uuid; idempotency uuid:=gen_random_uuid(); out jsonb;
 request jsonb:='{"title":"Fixture","description":"Fictional request","department":"Ward","items":[{"name":"Stationery","quantity":2,"unitPrice":"100.00"}]}';
 today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 PERFORM set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000001',true);
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000011',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000021',true);
 r:=(cloud_emr.operations('requisition','create',request,idempotency)->>'id')::uuid;
 out:=cloud_emr.operations('requisition','create',request,idempotency);
 IF out IS NULL OR (out->>'id')::uuid IS DISTINCT FROM r OR out->>'replayed' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Requisition retry failed'; END IF;
 i:=(cloud_emr.operations('incident','create','{"title":"Fixture","description":"Fictional incident","department":"Ward","severity":"LOW"}',gen_random_uuid())->>'id')::uuid;
 BEGIN
  PERFORM cloud_emr.operations('requisition','review',jsonb_build_object('id',r,'status','APPROVED'),gen_random_uuid());
  RAISE EXCEPTION 'Staff was allowed to review';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
  PERFORM cloud_emr.staff_performance(jsonb_build_object('from',today,'to',today));
  RAISE EXCEPTION 'Staff was allowed to view performance';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000012',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000022',true);
 PERFORM cloud_emr.operations('requisition','review',jsonb_build_object('id',r,'status','APPROVED'),gen_random_uuid());
 PERFORM cloud_emr.operations('incident','respond',jsonb_build_object('id',i,'note','Fictional response'),gen_random_uuid());
 out:=cloud_emr.operations('incident','status',jsonb_build_object('id',i,'status','RESOLVED'),gen_random_uuid());
 IF out->>'status' IS DISTINCT FROM 'RESOLVED' THEN RAISE EXCEPTION 'Incident state failed'; END IF;
 out:=cloud_emr.staff_performance(jsonb_build_object('from',today,'to',today));
 IF out #>> '{0,metrics,TRIAGE_RECORDED}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Performance aggregation failed'; END IF;

 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000011',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000021',true);
 PERFORM cloud_emr.operations('requisition','deliver',jsonb_build_object('id',r,'note','Fixture receipt 1'),gen_random_uuid());
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000012',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000022',true);
 PERFORM cloud_emr.operations('requisition','verify',jsonb_build_object('id',r,'status','RECEIPTS_VERIFIED'),gen_random_uuid());
 out:=cloud_emr.operations('requisition','read',jsonb_build_object('id',r),gen_random_uuid());
 IF out->>'status' IS DISTINCT FROM 'RECEIPTS_VERIFIED' OR (out->>'total')::numeric IS DISTINCT FROM 200::numeric
 OR jsonb_array_length(out->'events') IS DISTINCT FROM 4 THEN RAISE EXCEPTION 'Requisition lifecycle failed'; END IF;

 PERFORM set_config('zakatech.hospital_id','a1100000-0000-4000-8000-000000000002',true);
 PERFORM set_config('zakatech.identity_id','a1100000-0000-4000-8000-000000000013',true);
 PERFORM set_config('zakatech.session_id','a1100000-0000-4000-8000-000000000023',true);
 out:=cloud_emr.operations('incident','list','{}',gen_random_uuid());
 IF out->'records' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Another hospital incident visible'; END IF;
 BEGIN
  PERFORM cloud_emr.operations('requisition','read',jsonb_build_object('id',r),gen_random_uuid());
  RAISE EXCEPTION 'Another hospital requisition visible';
 EXCEPTION WHEN no_data_found THEN NULL;
 END;
END;
$test$;
ROLLBACK TO SAVEPOINT operations_smoke;
