-- 121: Self-service sign-up and payments. Cloud staging and CI databases only; Monnify sandbox only.
--  * Sign-up creates the hospital at once (no operator review) and starts its free trial.
--  * A self-signed-up hospital pays a one-time setup fee when its trial ends; paying it issues the first
--    monthly invoice, which starts when the trial ends (or on the day of payment, if later).
--  * A monthly invoice that is paid activates (or extends) the subscription as soon as Monnify confirms it.
-- Every payment is confirmed by asking Monnify directly; a browser redirect or webhook only wakes the check.
-- Writes run as a dedicated automation operator with a two-minute session, created and revoked inside each call.
BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging or CI database only'; END IF;
END $$;
-- Seeded without SET ROLE: the installing superuser is not subject to row-level security.
INSERT INTO cloud_core.platform_operators(id,email,active,billing_enabled,overview_enabled)
 VALUES('7a7a0000-0000-4000-8000-000000000001','automation@zakatech.invalid',true,false,false);
SET LOCAL ROLE zak_cloud_owner;

CREATE FUNCTION cloud_core.horama_automation() RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
 $$ SELECT '7a7a0000-0000-4000-8000-000000000001'::uuid $$;
REVOKE ALL ON FUNCTION cloud_core.horama_automation() FROM PUBLIC;

CREATE TABLE cloud_core.horama_billing_settings(
 only_row boolean PRIMARY KEY DEFAULT true CHECK(only_row),
 setup_fee_kobo bigint NOT NULL CHECK(setup_fee_kobo>0),
 trial_days int NOT NULL CHECK(trial_days BETWEEN 1 AND 365),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO cloud_core.horama_billing_settings(setup_fee_kobo,trial_days) VALUES(50000000,14); -- ₦500,000; 14 days

CREATE TABLE cloud_core.horama_self_service(
 hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),
 application_id uuid NOT NULL UNIQUE REFERENCES cloud_core.facility_applications(id),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE cloud_core.horama_charges(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 kind text NOT NULL CHECK(kind IN ('SETUP','MONTHLY')),
 invoice_id uuid UNIQUE,
 amount_kobo bigint NOT NULL CHECK(amount_kobo>0),
 token text NOT NULL UNIQUE CHECK(token ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 paid_at timestamptz,
 paid_reference text,
 CHECK((kind='MONTHLY')=(invoice_id IS NOT NULL)),
 CHECK((paid_at IS NULL)=(paid_reference IS NULL)),
 FOREIGN KEY(invoice_id,hospital_id,amount_kobo) REFERENCES cloud_core.subscription_invoices(id,hospital_id,amount_kobo)
);
CREATE UNIQUE INDEX horama_one_setup_fee ON cloud_core.horama_charges(hospital_id) WHERE kind='SETUP';

CREATE TABLE cloud_core.horama_charge_attempts(
 reference text PRIMARY KEY CHECK(reference ~ '^ZC-PAY-[0-9a-f-]{36}$'),
 charge_id uuid NOT NULL REFERENCES cloud_core.horama_charges(id),
 amount_kobo bigint NOT NULL CHECK(amount_kobo>0),
 transaction_reference text UNIQUE CHECK(transaction_reference ~ '^MNFY[|][A-Za-z0-9|_-]{1,220}$'),
 checkout_url text CHECK(checkout_url LIKE 'https://sandbox.sdk.monnify.com/checkout/%' AND length(checkout_url)<=2048),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 initialized_at timestamptz,
 CHECK((transaction_reference IS NULL)=(initialized_at IS NULL) AND (checkout_url IS NULL)=(initialized_at IS NULL))
);
CREATE INDEX horama_attempts_by_charge ON cloud_core.horama_charge_attempts(charge_id,created_at DESC);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['horama_billing_settings','horama_self_service','horama_charges','horama_charge_attempts'] LOOP
  EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_horama_api,zak_cloud_provision,zak_cloud_runtime,zak_cloud_auth',t);
  EXECUTE format('CREATE POLICY pay_flow ON cloud_core.%I TO zak_cloud_owner USING(current_setting(''zakatech.view'',true)=''horama-pay'') WITH CHECK(current_setting(''zakatech.view'',true)=''horama-pay'')',t);
 END LOOP;
END $$;
-- horama_access() reads a hospital's own setup-fee state.
CREATE POLICY access_self_service ON cloud_core.horama_self_service FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-access' AND hospital_id=cloud_core.context_hospital());
CREATE POLICY access_charges ON cloud_core.horama_charges FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-access' AND hospital_id=cloud_core.context_hospital());
CREATE POLICY access_settings ON cloud_core.horama_billing_settings FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-access');
-- Reads the payment flow needs on existing tables (inside these functions only).
CREATE POLICY pay_flow_read ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner USING(current_setting('zakatech.view',true)='horama-pay');
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['subscriptions','subscription_invoices','subscription_receipts','hospital_onboarding','plan_choices','platform_plan_versions','plans'] LOOP
  EXECUTE format('CREATE POLICY pay_flow_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(current_setting(''zakatech.view'',true)=''horama-pay'')',t);
 END LOOP;
END $$;
-- The automation operator's short sessions.
CREATE POLICY automation_session ON cloud_core.platform_operator_sessions TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-pay' AND operator_id=cloud_core.horama_automation())
 WITH CHECK(current_setting('zakatech.view',true)='horama-pay' AND operator_id=cloud_core.horama_automation()
  AND expires_at<=clock_timestamp()+interval '2 minutes');

CREATE FUNCTION cloud_core.horama_automation_session() RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
DECLARE s uuid:=gen_random_uuid();
BEGIN
 INSERT INTO cloud_core.platform_operator_sessions(id,operator_id,expires_at) VALUES(s,cloud_core.horama_automation(),clock_timestamp()+interval '2 minutes');
 RETURN s;
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_automation_session() FROM PUBLIC;

-- Public sign-up (operator service, provisioning login): the hospital is created, activated and its first
-- administrator linked, ready for the administrator's emailed set-up link.
CREATE FUNCTION cloud_core.horama_signup(n text,s text,m text,p text,f text,l text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); a uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); sid uuid; h uuid; auto uuid:=cloud_core.horama_automation();
BEGIN
 IF session_user<>'zak_ops_provision' OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 IF length(trim(coalesce(n,''))) NOT BETWEEN 3 AND 120 OR coalesce(s,'') !~ '^[a-z][a-z0-9-]{2,39}$'
  OR s IN ('admin','app','api','www','platform','cloud','login','support','billing','auth','pay','h','setup','enroll','hospital')
  OR length(coalesce(m,''))>200 OR coalesce(m,'') !~ '^[a-z0-9._+-]+@[a-z0-9.-]+[.][a-z]{2,}$'
  OR coalesce(p,'') NOT IN ('DEMO_MONTHLY_V1','DEMO_PLUS_V1')
  OR length(trim(coalesce(f,''))) NOT BETWEEN 1 AND 80 OR length(trim(coalesce(l,''))) NOT BETWEEN 1 AND 80 THEN
  RAISE EXCEPTION 'Invalid sign-up' USING ERRCODE='22023';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 PERFORM pg_advisory_xact_lock(hashtextextended('zak-app-queue',0));
 IF (SELECT count(*) FROM cloud_core.horama_self_service WHERE created_at>now()-interval '1 hour')>=30 THEN
  RAISE EXCEPTION 'Too many sign-ups; try again later' USING ERRCODE='53400';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE slug=s) THEN RAISE EXCEPTION 'Hospital code taken' USING ERRCODE='23505';END IF;
 sid:=cloud_core.horama_automation_session();
 INSERT INTO cloud_core.facility_applications(id,name,slug,email,plan,decision,reviewed,reviewer,review_session,reason)
  VALUES(a,trim(n),s,m,p,'APPROVED',now(),auto,sid,'Automatic sign-up');
 h:=(cloud_core.request_hospital_provisioning(auto,sid,a,s,trim(n),m,p,'Automatic sign-up')->>'hospitalId')::uuid;
 INSERT INTO cloud_core.identities(id,email) VALUES(i,m);
 PERFORM cloud_core.link_onboarded_staff(auto,sid,h,i,jsonb_build_object('firstName',trim(f),'lastName',trim(l),'email',m,'role','ADMIN','reference','Automatic sign-up'),gen_random_uuid());
 PERFORM cloud_core.configure_onboarded_profile(auto,sid,h,0,jsonb_build_object('displayName',trim(n),'address','Not yet provided','email',m,'phone','Not yet provided','tagline','Zakatech EMR Cloud','primaryColor','#14766b','timezone','Africa/Lagos'));
 PERFORM cloud_core.configure_initial_hospital(auto,sid,h,1,'Self-service sign-up','Automatic sign-up',gen_random_uuid());
 PERFORM cloud_core.activate_onboarded_hospital(auto,sid,h,'Automatic sign-up');
 UPDATE cloud_core.facility_applications SET hospital_id=h WHERE id=a;
 INSERT INTO cloud_core.horama_self_service(hospital_id,application_id) VALUES(h,a);
 UPDATE cloud_core.platform_operator_sessions SET revoked_at=clock_timestamp() WHERE id=sid;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('hospitalId',h,'slug',s,'email',m);
END $$;

-- Hospital side (Horama API, inside the hospital's own context): the payment the hospital owes now, if any.
CREATE FUNCTION cloud_core.horama_pay_link() RETURNS jsonb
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
   SELECT setup_fee_kobo INTO fee FROM cloud_core.horama_billing_settings;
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

-- Pay page (operator service; anyone holding the link may pay, nothing else).
CREATE FUNCTION cloud_core.horama_pay_view(t text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); v jsonb;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT jsonb_build_object('hospital',h.name,'slug',h.slug,'kind',c.kind,'amountKobo',c.amount_kobo::text,'paid',c.paid_at IS NOT NULL,
   'payable',c.paid_at IS NULL AND h.status='ACTIVE' AND (c.kind='SETUP' OR (now() AT TIME ZONE 'Africa/Lagos')::date<=(i.period_start AT TIME ZONE 'Africa/Lagos')::date+7),
   'periodStart',i.period_start,'periodEnd',i.period_end)
  INTO v FROM cloud_core.horama_charges c JOIN cloud_core.hospitals h ON h.id=c.hospital_id
  LEFT JOIN cloud_core.subscription_invoices i ON i.id=c.invoice_id
  WHERE c.token=t AND t ~ '^[a-f0-9]{64}$';
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN v;
END $$;

CREATE FUNCTION cloud_core.horama_pay_prepare(t text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); v jsonb; c cloud_core.horama_charges%ROWTYPE; x cloud_core.horama_charge_attempts%ROWTYPE; r text;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 v:=cloud_core.horama_pay_view(t);
 IF v IS NULL THEN RAISE EXCEPTION 'Payment link not found' USING ERRCODE='P0002';END IF;
 IF NOT (v->>'payable')::boolean THEN RAISE EXCEPTION 'Nothing to pay on this link' USING ERRCODE='23505';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT * INTO c FROM cloud_core.horama_charges WHERE token=t FOR UPDATE;
 SELECT * INTO x FROM cloud_core.horama_charge_attempts WHERE charge_id=c.id AND initialized_at>clock_timestamp()-interval '40 minutes' ORDER BY created_at DESC LIMIT 1;
 IF FOUND THEN
  v:=jsonb_build_object('reference',x.reference,'amountKobo',x.amount_kobo::text,'transactionReference',x.transaction_reference,'checkoutUrl',x.checkout_url,'newIntent',false);
 ELSE
  IF (SELECT count(*) FROM cloud_core.horama_charge_attempts WHERE charge_id=c.id AND created_at>now()-interval '1 day')>=20 THEN
   RAISE EXCEPTION 'Too many payment attempts today' USING ERRCODE='53400';END IF;
  r:='ZC-PAY-'||gen_random_uuid()::text;
  INSERT INTO cloud_core.horama_charge_attempts(reference,charge_id,amount_kobo) VALUES(r,c.id,c.amount_kobo);
  v:=jsonb_build_object('reference',r,'amountKobo',c.amount_kobo::text,'newIntent',true);
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN v;
END $$;

CREATE FUNCTION cloud_core.horama_pay_confirm(t text,r text,tr text,u text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); x cloud_core.horama_charge_attempts%ROWTYPE;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 UPDATE cloud_core.horama_charge_attempts a SET transaction_reference=tr,checkout_url=u,initialized_at=clock_timestamp()
  FROM cloud_core.horama_charges c WHERE c.id=a.charge_id AND c.token=t AND a.reference=r AND a.initialized_at IS NULL RETURNING a.* INTO x;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment attempt not found' USING ERRCODE='P0002';END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('reference',x.reference,'transactionReference',x.transaction_reference,'checkoutUrl',x.checkout_url,'amountKobo',x.amount_kobo::text);
END $$;

-- Initialized attempts still unsettled: by link (return page), by reference (webhook) or all (background check).
CREATE FUNCTION cloud_core.horama_pay_pending(t text,ref text) RETURNS SETOF jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true);
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 RETURN QUERY SELECT jsonb_build_object('reference',a.reference,'transactionReference',a.transaction_reference,'amountKobo',a.amount_kobo::text)
  FROM cloud_core.horama_charge_attempts a JOIN cloud_core.horama_charges c ON c.id=a.charge_id
  WHERE c.paid_at IS NULL AND a.initialized_at>clock_timestamp()-interval '48 hours'
  AND (t IS NULL OR c.token=t) AND (ref IS NULL OR a.reference=ref)
  ORDER BY a.initialized_at DESC LIMIT 20;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
END $$;

-- Called only after Monnify itself reported this exact transaction PAID for the exact amount.
CREATE FUNCTION cloud_core.horama_pay_settle(r text,tr text,amount bigint) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); auto uuid:=cloud_core.horama_automation(); sid uuid;
 c cloud_core.horama_charges%ROWTYPE; i cloud_core.subscription_invoices%ROWTYPE; s cloud_core.subscriptions%ROWTYPE;
 plan text; price bigint; trial int; created timestamptz; starts timestamptz; ends timestamptz; d date;
BEGIN
 IF session_user<>'zak_ops_provision' OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT c2.* INTO c FROM cloud_core.horama_charge_attempts a JOIN cloud_core.horama_charges c2 ON c2.id=a.charge_id
  WHERE a.reference=r AND a.transaction_reference=tr AND a.amount_kobo=amount AND c2.amount_kobo=amount;
 IF NOT FOUND THEN RAISE EXCEPTION 'Exact payment identity and amount required' USING ERRCODE='23505';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||c.hospital_id::text,0));
 SELECT * INTO c FROM cloud_core.horama_charges WHERE id=c.id FOR UPDATE;
 IF c.paid_at IS NOT NULL THEN
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
  RETURN jsonb_build_object('settled',false,'alreadyPaid',true,'kind',c.kind,'hospitalId',c.hospital_id);
 END IF;
 IF c.kind='SETUP' THEN
  -- First monthly invoice: starts when the free trial ends, or today if that is later.
  SELECT trial_days INTO trial FROM cloud_core.horama_billing_settings;
  SELECT created_at INTO created FROM cloud_core.hospitals WHERE id=c.hospital_id;
  d:=greatest((now() AT TIME ZONE 'Africa/Lagos')::date,((created AT TIME ZONE 'Africa/Lagos')+make_interval(days=>trial))::date);
  plan:=coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=c.hospital_id ORDER BY seq DESC LIMIT 1),
                 (SELECT requested_plan_code FROM cloud_core.hospital_onboarding WHERE hospital_id=c.hospital_id));
  SELECT v.monthly_kobo INTO price FROM cloud_core.platform_plan_versions v JOIN cloud_core.plans p ON p.code=v.code AND p.active AND p.monthly_minor_units=v.monthly_kobo WHERE v.code=plan;
  IF price IS NULL THEN RAISE EXCEPTION 'Approved versioned plan required' USING ERRCODE='23505';END IF;
  starts:=d::timestamp AT TIME ZONE 'Africa/Lagos'; ends:=(d+interval '1 month') AT TIME ZONE 'Africa/Lagos';
  UPDATE cloud_core.horama_charges SET paid_at=clock_timestamp(),paid_reference=tr WHERE id=c.id;
  INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,scheduled)
   VALUES(gen_random_uuid(),c.hospital_id,plan,starts,ends,price,gen_random_uuid(),auto,true)
   ON CONFLICT(hospital_id,period_start) DO NOTHING;
 ELSE
  SELECT * INTO i FROM cloud_core.subscription_invoices WHERE id=c.invoice_id;
  IF EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE invoice_id=i.id) THEN
   UPDATE cloud_core.horama_charges SET paid_at=clock_timestamp(),paid_reference=tr WHERE id=c.id;
   PERFORM set_config('zakatech.view',coalesce(prior,''),true);
   RETURN jsonb_build_object('settled',false,'alreadyPaid',true,'kind',c.kind,'hospitalId',c.hospital_id);
  END IF;
  SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=c.hospital_id;
  IF FOUND AND s.period_end<>i.period_start THEN RAISE EXCEPTION 'Subscription period conflict; review required' USING ERRCODE='23505';END IF;
  sid:=cloud_core.horama_automation_session();
  INSERT INTO cloud_core.subscription_receipts(id,invoice_id,hospital_id,amount_kobo,request_id,bank_reference,review_reference,operator_id,session_id)
   VALUES(gen_random_uuid(),i.id,i.hospital_id,i.amount_kobo,gen_random_uuid(),tr,'Monnify sandbox payment verified automatically',auto,sid);
  INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end)
   VALUES(i.hospital_id,i.plan_code,'ACTIVE',i.period_start,i.period_end)
   ON CONFLICT(hospital_id) DO UPDATE SET plan_code=excluded.plan_code,status='ACTIVE',period_start=excluded.period_start,period_end=excluded.period_end,updated_at=now();
  UPDATE cloud_core.horama_charges SET paid_at=clock_timestamp(),paid_reference=tr WHERE id=c.id;
  UPDATE cloud_core.platform_operator_sessions SET revoked_at=clock_timestamp() WHERE id=sid;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('settled',true,'kind',c.kind,'hospitalId',c.hospital_id);
END $$;

-- Access: a self-signed-up hospital that paid its setup fee keeps full access until its first monthly
-- invoice is due, plus the usual 7 days' grace.
CREATE OR REPLACE FUNCTION cloud_core.horama_access(sandbox boolean) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE
 h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 state text; begins timestamptz; ends timestamptz; test_end timestamptz; created timestamptz; setup timestamptz; self boolean:=false;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-access',true);
 SELECT created_at INTO created FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE';
 IF NOT FOUND THEN
   state:='UNAVAILABLE';
 ELSE
   SELECT status,period_start,period_end INTO state,begins,ends FROM cloud_core.subscriptions WHERE hospital_id=h;
   self:=EXISTS(SELECT 1 FROM cloud_core.horama_self_service WHERE hospital_id=h);
   IF state IS NULL AND self THEN
     SELECT paid_at INTO setup FROM cloud_core.horama_charges WHERE hospital_id=h AND kind='SETUP' AND paid_at IS NOT NULL;
     IF setup IS NOT NULL THEN
       SELECT min(period_start) INTO ends FROM cloud_core.subscription_invoices WHERE hospital_id=h;
       state:='SETUP_PAID'; ends:=coalesce(ends,setup);
     END IF;
   END IF;
   IF sandbox AND current_database() IN ('zakatech_cloud_staging','zakatech_cloud_ci')
      AND coalesce(state,'') NOT IN ('CANCELLED','PAST_DUE','SETUP_PAID') THEN
     SELECT max(i.period_end) INTO test_end FROM cloud_core.horama_sandbox_periods p
      JOIN cloud_core.subscription_invoices i ON i.id=p.invoice_id AND i.hospital_id=p.hospital_id
      WHERE p.hospital_id=h AND i.period_start<=now() AND i.period_end>now();
     IF test_end IS NOT NULL AND (ends IS NULL OR test_end>ends OR begins>now()) THEN
       state:='SANDBOX'; begins:=now(); ends:=test_end;
     END IF;
   END IF;
   -- A self-signed-up hospital that pays during its trial has a first month starting when the trial ends.
   state:=CASE WHEN begins>now() AND NOT self THEN 'FUTURE'
     WHEN state IN ('SANDBOX','SETUP_PAID') THEN state
     ELSE cloud_core.commercial_status(state,ends,now()) END;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('status',state,'end',ends,'created',created,'asOf',now(),'setupFeeDue',self AND setup IS NULL AND state='NOT_STARTED');
END $$;

-- The operator console also lists invoices issued automatically.
CREATE OR REPLACE FUNCTION cloud_core.ops_queue(o uuid,x uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 PERFORM cloud_core.require_overview_operator(o,x);
 RETURN jsonb_build_object('requests',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT id,name,slug,email,plan,submitted FROM cloud_core.facility_applications WHERE decision='PENDING' ORDER BY submitted LIMIT 50)q),
 'audit',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT slug,decision,reviewed,reason FROM cloud_core.facility_applications WHERE decision<>'PENDING' ORDER BY reviewed DESC LIMIT 20)q),
 'invoices',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT i.id,h.slug,i.hospital_id,i.amount_kobo::text FROM cloud_core.subscription_invoices i JOIN cloud_core.hospitals h ON h.id=i.hospital_id WHERE i.operator_id IN (o,cloud_core.horama_automation()) AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id) ORDER BY i.period_start DESC LIMIT 50)q));
END $$;

REVOKE ALL ON FUNCTION cloud_core.horama_signup(text,text,text,text,text,text),cloud_core.horama_pay_link(),
 cloud_core.horama_pay_view(text),cloud_core.horama_pay_prepare(text),cloud_core.horama_pay_confirm(text,text,text,text),
 cloud_core.horama_pay_pending(text,text),cloud_core.horama_pay_settle(text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_signup(text,text,text,text,text,text),cloud_core.horama_pay_view(text),
 cloud_core.horama_pay_prepare(text),cloud_core.horama_pay_confirm(text,text,text,text),cloud_core.horama_pay_pending(text,text),
 cloud_core.horama_pay_settle(text,text,bigint) TO zak_cloud_provision;
GRANT EXECUTE ON FUNCTION cloud_core.horama_pay_link() TO zak_horama_api;
COMMIT;
