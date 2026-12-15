-- Disposable PostgreSQL CI fixtures. Roll back even the synthetic subscription.
BEGIN;
INSERT INTO cloud_core.plans(code,name,monthly_minor_units) VALUES('ACCESS_TEST','Access test',10000);
INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES
 ('21000000-0000-4000-8000-000000000001','access-test-a','Fictional access A','ACTIVE'),
 ('21000000-0000-4000-8000-000000000002','access-test-b','Fictional access B','ACTIVE'),
 ('21000000-0000-4000-8000-000000000003','access-test-c','Fictional access C','SUSPENDED');
INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end)
 VALUES('21000000-0000-4000-8000-000000000001','ACCESS_TEST','ACTIVE',now()-interval '30 days',now());
SET LOCAL ROLE zak_ci_horama;
DO $$
BEGIN
 IF cloud_core.horama_access(false) IS NOT NULL THEN RAISE EXCEPTION 'Unbound access'; END IF;
 PERFORM set_config('zakatech.hospital_id','21000000-0000-4000-8000-000000000001',true);
 IF cloud_core.horama_access(false)->>'status' IS DISTINCT FROM 'GRACE' THEN RAISE EXCEPTION 'Grace boundary'; END IF;
 PERFORM set_config('zakatech.hospital_id','21000000-0000-4000-8000-000000000002',true);
 IF cloud_core.horama_access(true)->>'status' IS DISTINCT FROM 'NOT_STARTED' THEN RAISE EXCEPTION 'Isolation'; END IF;
 PERFORM set_config('zakatech.hospital_id','21000000-0000-4000-8000-000000000003',true);
 IF cloud_core.horama_access(false)->>'status' IS DISTINCT FROM 'UNAVAILABLE' THEN RAISE EXCEPTION 'Suspension'; END IF;
 IF has_function_privilege(current_user,'cloud_core.horama_sbx_paid(uuid,uuid,text,text,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'API may not attest payments'; END IF;
END $$;
ROLLBACK;
