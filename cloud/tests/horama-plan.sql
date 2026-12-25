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
 IF cloud_core.horama_plan('other') IS NOT NULL THEN RAISE EXCEPTION 'Unlinked user'; END IF;
 v:=cloud_core.horama_plan('plan-admin');
 code:=v->'plans'->0->>'code';
 IF code IS NULL THEN RAISE EXCEPTION 'Expected seeded plan options'; END IF;
 IF cloud_core.horama_plan('plan-admin',code)->>'selection' IS DISTINCT FROM code THEN RAISE EXCEPTION 'Selection failed'; END IF;
 IF cloud_core.horama_plan('plan-admin')->>'selection' IS DISTINCT FROM code THEN RAISE EXCEPTION 'Selection not persisted'; END IF;
 BEGIN
   PERFORM cloud_core.horama_plan('plan-admin','unknown-plan');
   RAISE EXCEPTION 'Unknown plan accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL;
 END;
 PERFORM set_config('zakatech.hospital_id','23000000-0000-4000-8000-000000000002',true);
 IF cloud_core.horama_plan('plan-admin',code) IS NOT NULL THEN RAISE EXCEPTION 'Cross-hospital choice'; END IF;
END $$;
RESET ROLE;
INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,session_id)
 SELECT gen_random_uuid(),'23000000-0000-4000-8000-000000000001',v.code,now(),now()+interval '1 month',
        v.monthly_kobo,gen_random_uuid(),v.operator_id,v.session_id
 FROM cloud_core.platform_plan_versions v JOIN cloud_core.plan_choices p ON p.code=v.code
 WHERE p.hospital_id='23000000-0000-4000-8000-000000000001' LIMIT 1;
SET LOCAL ROLE zak_ci_horama;
SET LOCAL zakatech.hospital_id='23000000-0000-4000-8000-000000000001';
DO $$
DECLARE info jsonb:=cloud_core.horama_plan('plan-admin');
BEGIN
 IF info->>'outstanding' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Unpaid invoice missing'; END IF;
 BEGIN
  PERFORM cloud_core.horama_plan('plan-admin',info->>'selection');
  RAISE EXCEPTION 'Plan change allowed during open invoice';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
END $$;
ROLLBACK;
