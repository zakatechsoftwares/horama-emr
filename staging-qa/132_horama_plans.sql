-- 132: Basic, Standard and Premium plans (owner decision, 19 Dec 2026) and plan tiers for module access.
--   Basic    ₦300,000 setup, ₦100,000 a month  — outpatient clinic (tier 1)
--   Standard ₦400,000 setup, ₦150,000 a month  — + inpatient, maternity, theatre, HMO, roster, expenses (tier 2)
--   Premium  ₦500,000 setup, ₦200,000 a month  — + payroll and premium administration (tier 3)
-- Sign-up offers only these three. Hospitals on the earlier test plans keep tier 3 (every module) and their
-- test prices. Staging and CI only; production plans are published by a billing operator.
BEGIN;
-- Plan rows are inserted by the migration login (RLS policies on these tables admit only provisioning sessions).
DO $$
DECLARE s uuid; BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging and CI only'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.plans WHERE code='BASIC_V1') THEN
  s:=cloud_core.horama_automation_session();
  INSERT INTO cloud_core.plans(code,name,monthly_minor_units) VALUES
   ('BASIC_V1','Basic',10000000),('STANDARD_V1','Standard',15000000),('PREMIUM_V1','Premium',20000000);
  INSERT INTO cloud_core.platform_plan_versions(code,family,revision,monthly_kobo,operator_id,session_id,reference) VALUES
   ('BASIC_V1','BASIC',1,10000000,cloud_core.horama_automation(),s,'Owner decision 19 Dec 2026'),
   ('STANDARD_V1','STANDARD',1,15000000,cloud_core.horama_automation(),s,'Owner decision 19 Dec 2026'),
   ('PREMIUM_V1','PREMIUM',1,20000000,cloud_core.horama_automation(),s,'Owner decision 19 Dec 2026');
  UPDATE cloud_core.platform_operator_sessions SET revoked_at=clock_timestamp() WHERE id=s;
 END IF;
END $$;

SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_plan_terms(
 family text PRIMARY KEY CHECK(family ~ '^[A-Z][A-Z0-9_-]{1,29}$'),
 tier integer NOT NULL CHECK(tier BETWEEN 1 AND 3),
 setup_fee_kobo bigint CHECK(setup_fee_kobo IS NULL OR setup_fee_kobo>0)
);
ALTER TABLE cloud_core.horama_plan_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_plan_terms FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_plan_terms FROM PUBLIC;
CREATE POLICY horama_plan_terms ON cloud_core.horama_plan_terms FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true) IN ('horama-pay','horama-plan'));
-- The hospital's own application (its chosen plan), readable only inside these functions for that hospital.
CREATE POLICY horama_own_application ON cloud_core.facility_applications FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-pay' AND hospital_id=cloud_core.context_hospital());
RESET ROLE;
INSERT INTO cloud_core.horama_plan_terms(family,tier,setup_fee_kobo) VALUES
 ('BASIC',1,30000000),('STANDARD',2,40000000),('PREMIUM',3,50000000),
 ('DEMO_MONTHLY',3,NULL),('DEMO_PLUS',3,NULL);
SET LOCAL ROLE zak_cloud_owner;

CREATE OR REPLACE FUNCTION cloud_core.horama_signup(n text,s text,m text,p text,f text,l text,different boolean) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); a uuid:=gen_random_uuid(); look jsonb; result jsonb;
BEGIN
 IF session_user<>'zak_ops_provision' OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 IF length(trim(coalesce(n,''))) NOT BETWEEN 3 AND 120 OR coalesce(s,'') !~ '^[a-z][a-z0-9-]{2,39}$'
  OR s IN ('admin','app','api','www','platform','cloud','login','support','billing','auth','pay','h','setup','enroll','hospital')
  OR length(coalesce(m,''))>200 OR coalesce(m,'') !~ '^[a-z0-9._+-]+@[a-z0-9.-]+[.][a-z]{2,}$'
  OR coalesce(p,'') NOT IN ('BASIC_V1','STANDARD_V1','PREMIUM_V1')
  OR length(trim(coalesce(f,''))) NOT BETWEEN 1 AND 80 OR length(trim(coalesce(l,''))) NOT BETWEEN 1 AND 80 THEN
  RAISE EXCEPTION 'Invalid sign-up' USING ERRCODE='22023';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 PERFORM pg_advisory_xact_lock(hashtextextended('zak-app-queue',0));
 IF (SELECT count(*) FROM cloud_core.facility_applications WHERE self_service AND submitted>now()-interval '1 hour')>=30 THEN
  RAISE EXCEPTION 'Too many sign-ups; try again later' USING ERRCODE='53400';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE slug=s) OR EXISTS(SELECT 1 FROM cloud_core.identities WHERE email=m) THEN
  RAISE EXCEPTION 'Hospital code or email already in use' USING ERRCODE='23505';END IF;
 look:=cloud_core.horama_lookalike(trim(n),m);
 IF look IS NOT NULL AND NOT coalesce(different,false) THEN
  result:=jsonb_build_object('lookalike',true,'hospital',look->>'name','slug',look->>'slug','ownerHint',look->>'ownerHint');
 ELSIF look IS NOT NULL THEN
  INSERT INTO cloud_core.facility_applications(id,name,slug,email,plan,self_service,admin_first,admin_last,flag)
   VALUES(a,trim(n),s,m,p,true,trim(f),trim(l),'Looks like '||(look->>'slug')||' (same '||(look->>'why')||'); applicant says it is a different hospital');
  result:=jsonb_build_object('review',true);
 ELSE
  INSERT INTO cloud_core.facility_applications(id,name,slug,email,plan,decision,reviewed,reviewer,reason,self_service,admin_first,admin_last)
   VALUES(a,trim(n),s,m,p,'APPROVED',now(),cloud_core.horama_automation(),'Automatic sign-up',true,trim(f),trim(l));
  result:=cloud_core.horama_self_onboard(a);
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION cloud_core.horama_pay_link() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 inv cloud_core.subscription_invoices%ROWTYPE; c cloud_core.horama_charges%ROWTYPE; fee bigint; result jsonb;
BEGIN
 IF h IS NULL OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN
  SELECT i.* INTO inv FROM cloud_core.subscription_invoices i
   WHERE i.hospital_id=h AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id)
   AND (now() AT TIME ZONE 'Africa/Lagos')::date<=(i.period_start AT TIME ZONE 'Africa/Lagos')::date+7
   ORDER BY i.period_start LIMIT 1;
  IF FOUND THEN
   INSERT INTO cloud_core.horama_charges(hospital_id,kind,invoice_id,amount_kobo,token)
    VALUES(h,'MONTHLY',inv.id,inv.amount_kobo,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''))
    ON CONFLICT(invoice_id) DO NOTHING;
   SELECT * INTO c FROM cloud_core.horama_charges WHERE invoice_id=inv.id;
  ELSIF EXISTS(SELECT 1 FROM cloud_core.horama_self_service WHERE hospital_id=h)
   AND NOT EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h) THEN
   -- The setup fee follows the plan chosen (latest in-app choice, else sign-up); older test plans keep the original single fee.
   SELECT t.setup_fee_kobo INTO fee FROM cloud_core.platform_plan_versions v JOIN cloud_core.horama_plan_terms t ON t.family=v.family
    WHERE v.code=coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=h ORDER BY seq DESC LIMIT 1),
     (SELECT plan FROM cloud_core.facility_applications WHERE hospital_id=h ORDER BY submitted DESC LIMIT 1));
   IF fee IS NULL THEN SELECT setup_fee_kobo INTO fee FROM cloud_core.horama_billing_settings; END IF;
   INSERT INTO cloud_core.horama_charges(hospital_id,kind,amount_kobo,token)
    VALUES(h,'SETUP',fee,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''))
    ON CONFLICT(hospital_id) WHERE kind='SETUP' DO NOTHING;
   SELECT * INTO c FROM cloud_core.horama_charges WHERE hospital_id=h AND kind='SETUP' AND paid_at IS NULL;
  END IF;
  IF c.id IS NOT NULL AND c.paid_at IS NULL THEN
   result:=jsonb_build_object('token',c.token,'kind',c.kind,'amountKobo',c.amount_kobo::text,
    'periodStart',inv.period_start,'periodEnd',inv.period_end);
  END IF;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN result;
END $$;

-- In-app plan choice offers only the three current plans.
CREATE OR REPLACE FUNCTION cloud_core.horama_plan(staff text, requested text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 actor_id uuid; options jsonb; chosen text; outstanding boolean; current_plan text;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-plan',true);
 SELECT k.identity_id INTO actor_id FROM cloud_core.staff_links k
 JOIN cloud_core.memberships m USING(hospital_id,identity_id)
 JOIN cloud_core.identities i ON i.id=k.identity_id
 JOIN cloud_core.hospitals hosp ON hosp.id=k.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=k.hospital_id AND u.id=k.staff_id
 WHERE k.hospital_id=h AND k.staff_id=staff AND m.active AND i.active AND m.role='HOSPITAL_ADMIN'
 AND hosp.status='ACTIVE' AND u.role='ADMIN' AND u."isActive";
 IF actor_id IS NULL THEN
   PERFORM set_config('zakatech.view',coalesce(prior,''),true);
   RETURN NULL;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||h::text,0));
 SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'code',code,'kobo',monthly_minor_units::text)
  ORDER BY monthly_minor_units,code),'[]'::jsonb) INTO options FROM (
   SELECT DISTINCT ON(v.family) p.code,p.name,p.monthly_minor_units
   FROM cloud_core.platform_plan_versions v JOIN cloud_core.plans p ON p.code=v.code
   WHERE p.active AND p.monthly_minor_units=v.monthly_kobo
   -- Only plans with published terms (Basic, Standard, Premium) are offered; earlier test plans are not.
   AND EXISTS(SELECT 1 FROM cloud_core.horama_plan_terms t WHERE t.family=v.family AND t.setup_fee_kobo IS NOT NULL)
   ORDER BY v.family,v.revision DESC) versions;
 SELECT plan_code INTO current_plan FROM cloud_core.subscriptions WHERE hospital_id=h;
 SELECT coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=h ORDER BY seq DESC LIMIT 1),
   current_plan,(SELECT requested_plan_code FROM cloud_core.hospital_onboarding WHERE hospital_id=h)) INTO chosen;
 SELECT EXISTS(SELECT 1 FROM cloud_core.subscription_invoices inv WHERE inv.hospital_id=h AND NOT EXISTS
   (SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.hospital_id=h AND r.invoice_id=inv.id)) INTO outstanding;
 IF requested IS NOT NULL THEN
   IF outstanding THEN RAISE EXCEPTION 'Open invoice' USING ERRCODE='23505'; END IF;
   IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(options) e WHERE e->>'code'=requested) THEN
     RAISE EXCEPTION 'Unavailable plan' USING ERRCODE='22023';
   END IF;
   IF chosen IS DISTINCT FROM requested THEN
     INSERT INTO cloud_core.plan_choices(hospital_id,actor,code) VALUES(h,actor_id,requested);
     chosen:=requested;
   END IF;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('plans',options,'selection',chosen,'current',current_plan,'outstanding',outstanding);
END $$;

-- The hospital's plan and tier, for module access (Horama API, inside the hospital's own context).
-- A plan with no terms (earlier test plans) keeps every module.
CREATE FUNCTION cloud_core.horama_plan_tier() RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true); c text; r jsonb;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 -- Paid period: the subscription's plan (a new choice applies from the next paid month).
 -- Before the first payment: the latest in-app choice, else the plan chosen at sign-up.
 SELECT plan_code INTO c FROM cloud_core.subscriptions WHERE hospital_id=h;
 IF c IS NULL THEN SELECT code INTO c FROM cloud_core.plan_choices WHERE hospital_id=h ORDER BY seq DESC LIMIT 1; END IF;
 IF c IS NULL THEN SELECT plan INTO c FROM cloud_core.facility_applications WHERE hospital_id=h ORDER BY submitted DESC LIMIT 1; END IF;
 SELECT jsonb_build_object('code',c,'name',coalesce(p.name,'Plan'),'tier',coalesce(t.tier,3)) INTO r
  FROM (SELECT c AS code) x LEFT JOIN cloud_core.plans p ON p.code=x.code
  LEFT JOIN cloud_core.platform_plan_versions v ON v.code=x.code LEFT JOIN cloud_core.horama_plan_terms t ON t.family=v.family;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_plan_tier() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_plan_tier() TO zak_horama_api;
COMMIT;
