-- Post-grace reactivation, staging and disposable CI only.
-- The unpaid invoice remains the one amount quoted to the hospital. If payment is
-- verified at/after due + 168 hours, create a new paid period starting at verification.
-- The original invoice remains in the immutable-period history, marked superseded.
-- Apply explicitly after review; this file is NOT part of automatic Cloud bootstrap.
BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Staging or CI database only'; END IF;
 IF to_regprocedure('cloud_core.horama_administration(text,text,text,text,boolean)') IS NULL
 OR NOT EXISTS(SELECT 1 FROM pg_policy WHERE polrelid='cloud_core.hospital_export_events'::regclass AND polname='native_admin_export') THEN
  RAISE EXCEPTION 'Install reviewed native administration migration 124 before reactivation'; END IF;
END $$;
SET LOCAL ROLE zak_cloud_owner;

ALTER TABLE cloud_core.subscription_invoices ADD COLUMN superseded_by uuid UNIQUE,
 ADD CONSTRAINT restart_invoice_not_self CHECK(superseded_by IS NULL OR superseded_by<>id),
 ADD CONSTRAINT restart_same_hospital_amount FOREIGN KEY(superseded_by,hospital_id,amount_kobo)
 REFERENCES cloud_core.subscription_invoices(id,hospital_id,amount_kobo);
-- Tenant-side link may repair a missed renewal scheduler. Only the contextual
-- hospital and automation-owned, scheduled, exact versioned-plan invoice is eligible.
CREATE POLICY restart_quote_insert ON cloud_core.subscription_invoices FOR INSERT TO zak_cloud_owner
 WITH CHECK(current_database() IN ('zakatech_cloud_staging','zakatech_cloud_ci')
 AND current_setting('zakatech.view',true)='horama-pay'
 AND pg_has_role(session_user,'zak_horama_api','MEMBER')
 AND hospital_id=cloud_core.context_hospital() AND operator_id=cloud_core.horama_automation()
 AND scheduled AND session_id IS NULL AND superseded_by IS NULL
 AND EXISTS(SELECT 1 FROM cloud_core.subscriptions s WHERE s.hospital_id=subscription_invoices.hospital_id
   AND s.status='ACTIVE' AND s.period_end=subscription_invoices.period_start
   AND s.period_end<=clock_timestamp())
 AND EXISTS(SELECT 1 FROM cloud_core.platform_plan_versions v JOIN cloud_core.plans p ON p.code=v.code
   WHERE v.code=subscription_invoices.plan_code AND p.active AND p.monthly_minor_units=v.monthly_kobo
   AND v.monthly_kobo=subscription_invoices.amount_kobo));
-- Serialize verified activation with an operator's facility-state update.
-- The policy is for a row lock only; it authorizes no new hospital writes.
CREATE POLICY restart_hospital_lock ON cloud_core.hospitals FOR UPDATE TO zak_cloud_owner
 USING(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-pay')
 WITH CHECK(false);
CREATE POLICY restart_supersede ON cloud_core.subscription_invoices FOR UPDATE TO zak_cloud_owner
 USING(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-pay' AND superseded_by IS NULL)
 WITH CHECK(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-pay' AND superseded_by IS NOT NULL);

-- Verified but unapplied provider payments are immutable reconciliation evidence,
-- not receipts or automatic credits. Only privileged operators see this queue.
CREATE TABLE cloud_core.horama_payment_reviews(
 reference text PRIMARY KEY REFERENCES cloud_core.horama_charge_attempts(reference),
 charge_id uuid NOT NULL REFERENCES cloud_core.horama_charges(id),
 transaction_reference text NOT NULL UNIQUE,
 amount_kobo bigint NOT NULL CHECK(amount_kobo>0),
 reason text NOT NULL CHECK(reason IN ('DUPLICATE_PAYMENT','HOSPITAL_INACTIVE','PERIOD_CONFLICT','INVOICE_ALREADY_SETTLED')),
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE cloud_core.horama_payment_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_payment_reviews FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_payment_reviews FROM PUBLIC,zak_horama_api,zak_cloud_provision,zak_cloud_runtime,zak_cloud_auth;
CREATE POLICY restart_review_read ON cloud_core.horama_payment_reviews FOR SELECT TO zak_cloud_owner
 USING(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-pay');
CREATE POLICY restart_review_hospital ON cloud_core.horama_payment_reviews FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-pay' AND EXISTS
   (SELECT 1 FROM cloud_core.horama_charges c WHERE c.id=charge_id AND c.hospital_id=cloud_core.context_hospital()));
CREATE POLICY restart_review_insert ON cloud_core.horama_payment_reviews FOR INSERT TO zak_cloud_owner
 WITH CHECK(session_user='zak_ops_provision' AND current_setting('zakatech.view',true)='horama-pay');

-- Shared eligibility check; not callable by tenant or provisioning logins.
-- Assumes the caller has entered horama-pay and has taken the hospital lock for writes.
CREATE FUNCTION cloud_core.horama_monthly_quote(h uuid) RETURNS uuid
 LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
DECLARE s cloud_core.subscriptions%ROWTYPE; inv cloud_core.subscription_invoices%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN RETURN NULL; END IF;
 SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=h;
 IF FOUND AND s.status<>'ACTIVE' THEN RETURN NULL; END IF;
 IF (SELECT count(*) FROM cloud_core.subscription_invoices i WHERE i.hospital_id=h AND i.superseded_by IS NULL
     AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id))<>1 THEN RETURN NULL; END IF;
 SELECT i.* INTO inv FROM cloud_core.subscription_invoices i WHERE i.hospital_id=h AND i.superseded_by IS NULL
     AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id);
 IF s.hospital_id IS NOT NULL AND (s.period_end<>inv.period_start OR s.period_end>clock_timestamp()) THEN RETURN NULL; END IF;
 -- A self-service first monthly invoice is not payable before setup is verified.
 IF s.hospital_id IS NULL AND EXISTS(SELECT 1 FROM cloud_core.horama_self_service WHERE hospital_id=h)
  AND NOT EXISTS(SELECT 1 FROM cloud_core.horama_charges WHERE hospital_id=h AND kind='SETUP' AND paid_at IS NOT NULL)
 THEN RETURN NULL; END IF;
 RETURN inv.id;
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_monthly_quote(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION cloud_core.horama_pay_link() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 inv cloud_core.subscription_invoices%ROWTYPE; c cloud_core.horama_charges%ROWTYPE; fee bigint; result jsonb;
 q uuid; restarted boolean:=false;
BEGIN
 IF h IS NULL OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||h::text,0));
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN
  -- Repair missed renewal jobs (including after grace). Keep the old due date as
  -- the price quote; no new paid period is created until verification.
  INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,scheduled)
   SELECT gen_random_uuid(),s.hospital_id,v.code,s.period_end,((s.period_end AT TIME ZONE 'Africa/Lagos')+interval '1 month') AT TIME ZONE 'Africa/Lagos',v.monthly_kobo,gen_random_uuid(),cloud_core.horama_automation(),true
   FROM cloud_core.subscriptions s
   JOIN cloud_core.platform_plan_versions v ON v.code=coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=h ORDER BY seq DESC LIMIT 1),s.plan_code)
   JOIN cloud_core.plans p ON p.code=v.code AND p.active AND p.monthly_minor_units=v.monthly_kobo
   WHERE s.hospital_id=h AND s.status='ACTIVE' AND s.period_end<=clock_timestamp()
    AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_invoices i WHERE i.hospital_id=h AND i.superseded_by IS NULL
      AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id))
   ON CONFLICT(hospital_id,period_start) DO NOTHING;
  q:=cloud_core.horama_monthly_quote(h);
  IF q IS NOT NULL THEN
   SELECT * INTO inv FROM cloud_core.subscription_invoices WHERE id=q;
   INSERT INTO cloud_core.horama_charges(hospital_id,kind,invoice_id,amount_kobo,token)
    VALUES(h,'MONTHLY',inv.id,inv.amount_kobo,replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''))
    ON CONFLICT(invoice_id) DO NOTHING;
   SELECT * INTO c FROM cloud_core.horama_charges WHERE invoice_id=inv.id;
   restarted:=clock_timestamp()>=inv.period_start+interval '168 hours';
  ELSIF EXISTS(SELECT 1 FROM cloud_core.horama_self_service WHERE hospital_id=h)
   AND NOT EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h)
   AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_invoices WHERE hospital_id=h)
   AND NOT EXISTS(SELECT 1 FROM cloud_core.horama_charges WHERE hospital_id=h AND kind='SETUP' AND paid_at IS NOT NULL) THEN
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
    'reactivation',restarted,'reviewRequired',EXISTS(SELECT 1 FROM cloud_core.horama_payment_reviews pr WHERE pr.charge_id=c.id),'periodStart',CASE WHEN NOT restarted THEN inv.period_start END,'periodEnd',CASE WHEN NOT restarted THEN inv.period_end END);
  END IF;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION cloud_core.horama_pay_view(t text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); v jsonb;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT jsonb_build_object('hospital',h.name,'slug',h.slug,'kind',c.kind,'amountKobo',c.amount_kobo::text,'paid',c.paid_at IS NOT NULL,
   'payable',c.paid_at IS NULL AND h.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM cloud_core.horama_payment_reviews pr WHERE pr.charge_id=c.id) AND (CASE WHEN c.kind='SETUP' THEN
      NOT EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h.id)
      AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_invoices WHERE hospital_id=h.id)
    ELSE coalesce(cloud_core.horama_monthly_quote(h.id)=i.id,false) END),
   'reactivation',i.superseded_by IS NOT NULL OR (c.paid_at IS NULL AND c.kind='MONTHLY' AND clock_timestamp()>=i.period_start+interval '168 hours'),
   'periodStart',CASE WHEN newi.id IS NOT NULL THEN newi.period_start WHEN c.paid_at IS NOT NULL OR clock_timestamp()<i.period_start+interval '168 hours' THEN i.period_start END,
   'periodEnd',CASE WHEN newi.id IS NOT NULL THEN newi.period_end WHEN c.paid_at IS NOT NULL OR clock_timestamp()<i.period_start+interval '168 hours' THEN i.period_end END,
   'reviewRequired',EXISTS(SELECT 1 FROM cloud_core.horama_payment_reviews pr WHERE pr.charge_id=c.id))
  INTO v FROM cloud_core.horama_charges c JOIN cloud_core.hospitals h ON h.id=c.hospital_id
  LEFT JOIN cloud_core.subscription_invoices i ON i.id=c.invoice_id
  LEFT JOIN cloud_core.subscription_invoices newi ON newi.id=i.superseded_by
  WHERE c.token=t AND t ~ '^[a-f0-9]{64}$';
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN v;
END $$;

CREATE OR REPLACE FUNCTION cloud_core.horama_pay_prepare(t text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); v jsonb; c cloud_core.horama_charges%ROWTYPE; x cloud_core.horama_charge_attempts%ROWTYPE; r text;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT * INTO c FROM cloud_core.horama_charges WHERE token=t;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment link not found' USING ERRCODE='P0002';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||c.hospital_id::text,0));
 v:=cloud_core.horama_pay_view(t);
 IF v IS NULL THEN RAISE EXCEPTION 'Payment link not found' USING ERRCODE='P0002';END IF;
 IF NOT (v->>'payable')::boolean THEN RAISE EXCEPTION 'Nothing to pay on this link' USING ERRCODE='23505';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT * INTO c FROM cloud_core.horama_charges WHERE token=t FOR UPDATE;
 IF EXISTS(SELECT 1 FROM cloud_core.horama_payment_reviews WHERE charge_id=c.id) THEN RAISE EXCEPTION 'Verified payment requires review' USING ERRCODE='23505';END IF;
 SELECT * INTO x FROM cloud_core.horama_charge_attempts WHERE charge_id=c.id AND initialized_at>clock_timestamp()-interval '40 minutes' ORDER BY created_at DESC LIMIT 1;
 IF FOUND THEN
  v:=jsonb_build_object('reference',x.reference,'amountKobo',x.amount_kobo::text,'transactionReference',x.transaction_reference,'checkoutUrl',x.checkout_url,'newIntent',false);
 ELSE
  IF EXISTS(SELECT 1 FROM cloud_core.horama_charge_attempts WHERE charge_id=c.id AND initialized_at IS NULL AND created_at>clock_timestamp()-interval '5 minutes') THEN
    RAISE EXCEPTION 'Checkout initialization in progress; retry later' USING ERRCODE='23505';END IF;
  IF (SELECT count(*) FROM cloud_core.horama_charge_attempts WHERE charge_id=c.id AND created_at>now()-interval '1 day')>=20 THEN
   RAISE EXCEPTION 'Too many payment attempts today' USING ERRCODE='53400';END IF;
  r:='ZC-PAY-'||gen_random_uuid()::text;
  INSERT INTO cloud_core.horama_charge_attempts(reference,charge_id,amount_kobo) VALUES(r,c.id,c.amount_kobo);
  v:=jsonb_build_object('reference',r,'amountKobo',c.amount_kobo::text,'newIntent',true);
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN v;
END $$;

CREATE OR REPLACE FUNCTION cloud_core.horama_pay_pending(t text,ref text) RETURNS SETOF jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true);
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 RETURN QUERY SELECT jsonb_build_object('reference',a.reference,'transactionReference',a.transaction_reference,'amountKobo',a.amount_kobo::text)
  FROM cloud_core.horama_charge_attempts a JOIN cloud_core.horama_charges c ON c.id=a.charge_id
  WHERE a.initialized_at IS NOT NULL AND (a.initialized_at>clock_timestamp()-interval '48 hours' OR t IS NOT NULL OR ref IS NOT NULL)
  AND (c.paid_reference IS DISTINCT FROM a.transaction_reference)
  AND NOT EXISTS(SELECT 1 FROM cloud_core.horama_payment_reviews pr WHERE pr.reference=a.reference)
  AND (t IS NULL OR c.token=t) AND (ref IS NULL OR a.reference=ref)
  ORDER BY a.initialized_at DESC LIMIT 20;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.horama_pay_settle(r text,tr text,amount bigint) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); auto uuid:=cloud_core.horama_automation(); sid uuid;
 c cloud_core.horama_charges%ROWTYPE; i cloud_core.subscription_invoices%ROWTYPE; s cloud_core.subscriptions%ROWTYPE;
 plan text; price bigint; trial int; created timestamptz; starts timestamptz; ends timestamptz; d date; verified_at timestamptz; why text; replacement uuid; facility_state text;
BEGIN
 IF session_user<>'zak_ops_provision' OR current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci') THEN RAISE EXCEPTION 'Restricted' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','horama-pay',true);
 SELECT c2.* INTO c FROM cloud_core.horama_charge_attempts a JOIN cloud_core.horama_charges c2 ON c2.id=a.charge_id
  WHERE a.reference=r AND a.transaction_reference=tr AND a.amount_kobo=amount AND c2.amount_kobo=amount;
 IF NOT FOUND THEN RAISE EXCEPTION 'Exact payment identity and amount required' USING ERRCODE='23505';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||c.hospital_id::text,0));
 SELECT * INTO c FROM cloud_core.horama_charges WHERE id=c.id FOR UPDATE;
 SELECT status INTO facility_state FROM cloud_core.hospitals WHERE id=c.hospital_id FOR SHARE;
 verified_at:=clock_timestamp();
 IF EXISTS(SELECT 1 FROM cloud_core.horama_payment_reviews WHERE reference=r) THEN
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
  RETURN jsonb_build_object('settled',false,'reviewRequired',true);
 END IF;
 IF c.paid_at IS NOT NULL AND c.paid_reference=tr THEN
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
  RETURN jsonb_build_object('settled',false,'alreadyPaid',true,'kind',c.kind,'hospitalId',c.hospital_id);
 END IF;
 IF c.paid_at IS NOT NULL THEN why:='DUPLICATE_PAYMENT';
 ELSIF facility_state IS DISTINCT FROM 'ACTIVE' THEN why:='HOSPITAL_INACTIVE';
 ELSIF EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE bank_reference=tr) THEN why:='INVOICE_ALREADY_SETTLED';
 ELSIF c.kind='MONTHLY' THEN
  SELECT * INTO i FROM cloud_core.subscription_invoices WHERE id=c.invoice_id;
  IF i.superseded_by IS NOT NULL OR EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE invoice_id=i.id) THEN why:='INVOICE_ALREADY_SETTLED';
  ELSIF cloud_core.horama_monthly_quote(c.hospital_id) IS DISTINCT FROM i.id THEN why:='PERIOD_CONFLICT'; END IF;
 ELSIF EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=c.hospital_id)
  OR EXISTS(SELECT 1 FROM cloud_core.subscription_invoices WHERE hospital_id=c.hospital_id) THEN why:='PERIOD_CONFLICT';
 END IF;
 IF why IS NOT NULL THEN
  INSERT INTO cloud_core.horama_payment_reviews(reference,charge_id,transaction_reference,amount_kobo,reason) VALUES(r,c.id,tr,amount,why);
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
  RETURN jsonb_build_object('settled',false,'reviewRequired',true);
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
  -- During grace the original billing period is retained. At or after its exact cutoff,
  -- use the verified reactivation time (Lagos calendar month) and retain the old invoice.
  IF verified_at>=i.period_start+interval '168 hours' THEN
    starts:=verified_at; ends:=((starts AT TIME ZONE 'Africa/Lagos')+interval '1 month') AT TIME ZONE 'Africa/Lagos';
    replacement:=gen_random_uuid();
    INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,scheduled)
     VALUES(replacement,i.hospital_id,i.plan_code,starts,ends,i.amount_kobo,gen_random_uuid(),auto,true);
    UPDATE cloud_core.subscription_invoices SET superseded_by=replacement WHERE id=i.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Invoice supersession failed'; END IF;
    SELECT * INTO i FROM cloud_core.subscription_invoices WHERE id=replacement;
  END IF;
  sid:=cloud_core.horama_automation_session();
  INSERT INTO cloud_core.subscription_receipts(id,invoice_id,hospital_id,amount_kobo,request_id,bank_reference,review_reference,operator_id,session_id)
   VALUES(gen_random_uuid(),i.id,i.hospital_id,i.amount_kobo,gen_random_uuid(),tr,CASE WHEN replacement IS NULL THEN 'Monnify sandbox payment verified automatically' ELSE 'Monnify sandbox reactivation verified automatically' END,auto,sid);
  INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end)
   VALUES(i.hospital_id,i.plan_code,'ACTIVE',i.period_start,i.period_end)
   ON CONFLICT(hospital_id) DO UPDATE SET plan_code=excluded.plan_code,status='ACTIVE',period_start=excluded.period_start,period_end=excluded.period_end,updated_at=now();
  UPDATE cloud_core.horama_charges SET paid_at=clock_timestamp(),paid_reference=tr WHERE id=c.id;
  UPDATE cloud_core.platform_operator_sessions SET revoked_at=clock_timestamp() WHERE id=sid;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('settled',true,'kind',c.kind,'hospitalId',c.hospital_id,'reactivation',replacement IS NOT NULL);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.schedule_renewals() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE subject uuid; done int:=0;n int;
BEGIN
 IF session_user<>'zak_ops_provision' THEN RAISE EXCEPTION 'Restricted job' USING ERRCODE='42501';END IF;
 FOR subject IN SELECT s.hospital_id FROM cloud_core.subscriptions s WHERE s.status='ACTIVE' AND s.period_end<=now() AND s.period_end+interval '168 hours'>now() AND NOT EXISTS(SELECT FROM cloud_core.subscription_invoices i WHERE i.hospital_id=s.hospital_id AND i.period_start=s.period_end) ORDER BY s.period_end LIMIT 50 LOOP
  IF NOT pg_try_advisory_xact_lock(hashtextextended('cloud:subscription:'||subject::text,0)) THEN CONTINUE; END IF;
  INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,scheduled)
  SELECT gen_random_uuid(),s.hospital_id,v.code,s.period_end,((s.period_end AT TIME ZONE 'Africa/Lagos')+interval '1 month') AT TIME ZONE 'Africa/Lagos',v.monthly_kobo,gen_random_uuid(),o.operator_id,true
  FROM cloud_core.subscriptions s JOIN cloud_core.hospitals h ON h.id=s.hospital_id JOIN cloud_core.hospital_onboarding o ON o.hospital_id=h.id
  JOIN cloud_core.platform_plan_versions v ON v.code=coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=subject ORDER BY seq DESC LIMIT 1),s.plan_code)
  JOIN cloud_core.plans p ON p.code=v.code AND p.active AND p.monthly_minor_units=v.monthly_kobo
  WHERE s.hospital_id=subject AND h.status='ACTIVE' AND s.status='ACTIVE' AND s.period_end<=now() AND s.period_end+interval '168 hours'>clock_timestamp()
  AND NOT EXISTS(SELECT FROM cloud_core.subscription_invoices i WHERE i.hospital_id=subject AND i.superseded_by IS NULL AND NOT EXISTS(SELECT FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id))
  ON CONFLICT(hospital_id,period_start) DO NOTHING;
  GET DIAGNOSTICS n=ROW_COUNT;done:=done+n;
 END LOOP;
 RETURN done;
END $$;

CREATE OR REPLACE FUNCTION cloud_core.issue_subscription_invoice(p_operator uuid,p_session uuid,p_hospital uuid,p_start date,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session); o cloud_core.hospital_onboarding%ROWTYPE; s cloud_core.subscriptions%ROWTYPE; inv cloud_core.subscription_invoices%ROWTYPE; plan text; price bigint; starts timestamptz; ends timestamptz; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date; iid uuid:=gen_random_uuid();
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF p_req IS NULL OR p_start IS NULL OR NOT isfinite(p_start) THEN RAISE EXCEPTION 'Explicit start and request required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||p_hospital::text,0));
 SELECT * INTO inv FROM cloud_core.subscription_invoices WHERE request_id=p_req;
 IF FOUND THEN
  IF inv.hospital_id<>p_hospital OR inv.operator_id<>actor OR (inv.period_start AT TIME ZONE 'Africa/Lagos')::date<>p_start THEN RAISE EXCEPTION 'Invoice request reused' USING ERRCODE='23505';END IF;
  RETURN jsonb_build_object('id',inv.id,'amountKobo',inv.amount_kobo::text,'periodStart',inv.period_start,'periodEnd',inv.period_end,'replayed',true);
 END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='ACTIVE') THEN RAISE EXCEPTION 'Active onboarded hospital required' USING ERRCODE='23505';END IF;
 SELECT * INTO o FROM cloud_core.hospital_onboarding WHERE hospital_id=p_hospital;
 SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=p_hospital;
 IF FOUND THEN
  IF s.status<>'ACTIVE' OR p_start<>(s.period_end AT TIME ZONE 'Africa/Lagos')::date OR p_start>today OR clock_timestamp()>=s.period_end+interval '168 hours' THEN RAISE EXCEPTION 'Due contiguous renewal within grace period required' USING ERRCODE='23505';END IF;
  plan:=s.plan_code;
 ELSE
  IF p_start<>today THEN RAISE EXCEPTION 'First subscription starts today' USING ERRCODE='22023';END IF;
  plan:=o.requested_plan_code;
 END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.subscription_invoices i WHERE i.hospital_id=p_hospital AND i.superseded_by IS NULL AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id)) THEN RAISE EXCEPTION 'Unpaid invoice already exists' USING ERRCODE='23505';END IF;
 plan:=coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=p_hospital ORDER BY seq DESC LIMIT 1),plan);
 SELECT v.monthly_kobo INTO price FROM cloud_core.platform_plan_versions v JOIN cloud_core.plans p ON p.code=v.code AND p.monthly_minor_units=v.monthly_kobo WHERE v.code=plan AND p.active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Approved versioned plan required' USING ERRCODE='23505';END IF;
 starts:=CASE WHEN s.hospital_id IS NOT NULL THEN s.period_end ELSE p_start::timestamp AT TIME ZONE 'Africa/Lagos' END;ends:=((starts AT TIME ZONE 'Africa/Lagos')+interval '1 month') AT TIME ZONE 'Africa/Lagos';
 INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,session_id) VALUES(iid,p_hospital,plan,starts,ends,price,p_req,actor,p_session);
 RETURN jsonb_build_object('id',iid,'amountKobo',price::text,'currency','NGN','periodStart',starts,'periodEnd',ends,'replayed',false,'paymentInitiated',false);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.attest_subscription_receipt(p_operator uuid,p_session uuid,p_hospital uuid,p_invoice uuid,p_amount bigint,p_bank text,p_review text,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session); i cloud_core.subscription_invoices%ROWTYPE; r cloud_core.subscription_receipts%ROWTYPE; s cloud_core.subscriptions%ROWTYPE; rid uuid:=gen_random_uuid(); today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF p_req IS NULL OR p_amount IS NULL OR p_amount<=0 OR length(trim(coalesce(p_bank,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_review,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Exact payment and independent reconciliation evidence required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||p_hospital::text,0));
 SELECT * INTO r FROM cloud_core.subscription_receipts WHERE request_id=p_req;
 IF FOUND THEN
  IF r.hospital_id<>p_hospital OR r.invoice_id<>p_invoice OR r.amount_kobo<>p_amount OR r.bank_reference<>trim(p_bank) OR r.review_reference<>trim(p_review) OR r.operator_id<>actor THEN RAISE EXCEPTION 'Receipt request reused' USING ERRCODE='23505';END IF;
  RETURN jsonb_build_object('receiptId',r.id,'invoiceId',r.invoice_id,'amountKobo',r.amount_kobo::text,'replayed',true,'bankVerifiedBySystem',false);
 END IF;
 SELECT * INTO i FROM cloud_core.subscription_invoices WHERE id=p_invoice AND hospital_id=p_hospital;
 IF NOT FOUND THEN RAISE EXCEPTION 'Subscription invoice not found' USING ERRCODE='P0002';END IF;
 IF p_amount<>i.amount_kobo THEN RAISE EXCEPTION 'Exact invoice amount required' USING ERRCODE='22023';END IF;
 IF i.superseded_by IS NOT NULL OR EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE invoice_id=i.id) OR NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='ACTIVE') OR clock_timestamp()>=i.period_start+interval '168 hours' THEN RAISE EXCEPTION 'Already settled, inactive or stale invoice requires review' USING ERRCODE='23505';END IF;
 SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=p_hospital;
 IF FOUND AND (s.status<>'ACTIVE' OR s.period_end<>i.period_start OR (s.plan_code<>i.plan_code AND i.plan_code IS DISTINCT FROM (SELECT code FROM cloud_core.plan_choices WHERE hospital_id=p_hospital ORDER BY seq DESC LIMIT 1))) THEN RAISE EXCEPTION 'Subscription period conflict' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.subscription_receipts(id,invoice_id,hospital_id,amount_kobo,request_id,bank_reference,review_reference,operator_id,session_id) VALUES(rid,i.id,p_hospital,p_amount,p_req,trim(p_bank),trim(p_review),actor,p_session);
 INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end) VALUES(p_hospital,i.plan_code,'ACTIVE',i.period_start,i.period_end) ON CONFLICT(hospital_id) DO UPDATE SET plan_code=excluded.plan_code,status='ACTIVE',period_start=excluded.period_start,period_end=excluded.period_end,updated_at=now();
 RETURN jsonb_build_object('receiptId',rid,'invoiceId',i.id,'amountKobo',p_amount::text,'replayed',false,'bankVerifiedBySystem',false,'paymentAttested',true,'periodEnd',i.period_end);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.read_subscription_status(p_operator uuid,p_session uuid,p_hospital uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session); s cloud_core.subscriptions%ROWTYPE; unpaid numeric;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=p_hospital;
 SELECT coalesce(sum(i.amount_kobo),0) INTO unpaid FROM cloud_core.subscription_invoices i WHERE i.hospital_id=p_hospital AND i.superseded_by IS NULL AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id);
 RETURN jsonb_build_object('hospitalId',p_hospital,'status',cloud_core.commercial_status(s.status,s.period_end,now()),'planCode',s.plan_code,'periodStart',s.period_start,'periodEnd',s.period_end,'graceUntil',s.period_end+interval '168 hours','unpaidKobo',unpaid::text,'clinicalAccessChanged',false,'automaticChargeEnabled',false);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.platform_subscription_metrics(p_operator uuid,p_session uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(p_operator,p_session); statuses jsonb; months jsonb; active_count int; total int; billed numeric; collected numeric; outstanding numeric; mrr numeric; staff_count int;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_core.platform_operators WHERE id=actor AND billing_enabled AND active) THEN RAISE EXCEPTION 'Financial overview privilege required' USING ERRCODE='42501';END IF;
 SELECT count(*),count(*) FILTER(WHERE h.status='ACTIVE') INTO total,active_count FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id;
 SELECT coalesce(jsonb_object_agg(x.status,x.n),'{}'::jsonb) INTO statuses FROM (SELECT cloud_core.commercial_status(s.status,s.period_end,now()) status,count(*) n FROM cloud_core.hospital_onboarding o LEFT JOIN cloud_core.subscriptions s ON s.hospital_id=o.hospital_id GROUP BY 1) x;
 SELECT coalesce(sum(amount_kobo),0) INTO billed FROM cloud_core.subscription_invoices WHERE superseded_by IS NULL;
 SELECT coalesce(sum(amount_kobo),0) INTO collected FROM cloud_core.subscription_receipts;
 outstanding:=billed-collected;
 SELECT coalesce(sum(v.monthly_kobo),0) INTO mrr FROM cloud_core.subscriptions s JOIN cloud_core.platform_plan_versions v ON v.code=s.plan_code JOIN cloud_core.hospitals h ON h.id=s.hospital_id WHERE h.status='ACTIVE' AND cloud_core.commercial_status(s.status,s.period_end,now())='ACTIVE';
 SELECT count(*) INTO staff_count FROM cloud_core.memberships m JOIN cloud_core.hospital_onboarding o ON o.hospital_id=m.hospital_id WHERE m.active;
 WITH calendar AS (SELECT generate_series(date_trunc('month',now() AT TIME ZONE 'Africa/Lagos')-interval '11 months',date_trunc('month',now() AT TIME ZONE 'Africa/Lagos'),interval '1 month') AS month_start),
 receipts AS (SELECT date_trunc('month',recorded_at AT TIME ZONE 'Africa/Lagos') AS month_start,sum(amount_kobo) amount FROM cloud_core.subscription_receipts GROUP BY 1)
 SELECT jsonb_agg(jsonb_build_object('month',to_char(c.month_start,'YYYY-MM'),'attestedReceiptsKobo',coalesce(r.amount,0)::text) ORDER BY c.month_start) INTO months FROM calendar c LEFT JOIN receipts r USING(month_start);
 RETURN jsonb_build_object('hospitalCount',total,'activeHospitalCount',active_count,'commercialStatuses',statuses,'activeMembershipCount',staff_count,'invoicedKobo',billed::text,'attestedReceiptsKobo',collected::text,'unpaidKobo',outstanding::text,'activeMonthlyContractKobo',mrr::text,'monthlyReceipts',months,'currency','NGN','bankVerifiedBySystem',false,'includesClinicalData',false);
END $$;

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
 SELECT EXISTS(SELECT 1 FROM cloud_core.subscription_invoices inv WHERE inv.hospital_id=h AND inv.superseded_by IS NULL AND NOT EXISTS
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

CREATE OR REPLACE FUNCTION cloud_core.horama_administration(staff text,operation text,reason_text text,authority text,confirmed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 prev_actor text:=current_setting('zakatech.native_admin',true);
 actor uuid; p_request uuid:=gen_random_uuid(); result jsonb;
 profile_data jsonb; settings jsonb; invoices jsonb; receipts jsonb; sub jsonb; hospital jsonb;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-plan',true);
 SELECT k.identity_id INTO actor FROM cloud_core.staff_links k
 JOIN cloud_core.memberships m USING(hospital_id,identity_id)
 JOIN cloud_core.identities i ON i.id=k.identity_id
 JOIN cloud_core.hospitals hosp ON hosp.id=k.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=k.hospital_id AND u.id=k.staff_id
 WHERE k.hospital_id=h AND k.staff_id=staff AND m.active AND i.active AND m.role='HOSPITAL_ADMIN'
 AND hosp.status='ACTIVE' AND u.role='ADMIN' AND u."isActive";

 IF actor IS NULL THEN
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
  RETURN NULL;
 END IF;
 PERFORM set_config('zakatech.native_admin',actor::text,true);
 IF operation='EXPORT' THEN
 -- Scope and bounds: no patient/staff identifiers, credentials, clinical records or bank references.
 IF (SELECT count(*) FROM cloud_core.subscription_invoices WHERE hospital_id=h)>1200 OR (SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id=h)>1200 THEN RAISE EXCEPTION 'Large export requires reviewed pagination' USING ERRCODE='23505';END IF;
 SELECT jsonb_build_object('id',id,'slug',slug,'name',name,'status',status) INTO hospital FROM cloud_core.hospitals WHERE id=h;
 SELECT jsonb_build_object('revision',revision,'profile',profile-'logo') INTO profile_data FROM cloud_core.hospital_profiles WHERE hospital_id=h;
 SELECT coalesce(jsonb_object_agg(setting_key,setting_value),'{}'::jsonb) INTO settings FROM cloud_core.hospital_settings WHERE hospital_id=h;
 SELECT settings || coalesce(jsonb_object_agg(key,value),'{}'::jsonb) INTO settings FROM cloud_emr."AppSetting" WHERE hospital_id=h AND key IN ('HOSPITAL_NAME','HOSPITAL_TAGLINE','HOSPITAL_ADDRESS','HOSPITAL_PHONE','HOSPITAL_EMAIL');
 SELECT jsonb_build_object('planCode',plan_code,'status',status,'periodStart',period_start,'periodEnd',period_end) INTO sub FROM cloud_core.subscriptions WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('invoiceId',id,'planCode',plan_code,'periodStart',period_start,'periodEnd',period_end,'amountKobo',amount_kobo::text,'currency',currency,'issuedAt',issued_at,'supersededBy',superseded_by) ORDER BY period_start,id),'[]'::jsonb) INTO invoices FROM cloud_core.subscription_invoices WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('receiptId',id,'invoiceId',invoice_id,'amountKobo',amount_kobo::text,'recordedAt',recorded_at) ORDER BY recorded_at,id),'[]'::jsonb) INTO receipts FROM cloud_core.subscription_receipts WHERE hospital_id=h;
 INSERT INTO cloud_core.hospital_export_events(hospital_id,request_id,identity_id,scope) VALUES(h,p_request,actor,'ADMINISTRATIVE_V1');
 result:=jsonb_build_object('format','ADMINISTRATIVE_V1','exportedAt',clock_timestamp(),'hospital',hospital,'profile',profile_data,'settings',settings,'subscription',sub,'invoices',invoices,'receipts',receipts,'clinicalRecordsIncluded',false,'completeHospitalExport',false);

 ELSIF operation IN ('STATUS','REQUEST') THEN
  IF operation='REQUEST' THEN
   IF confirmed IS NOT TRUE OR length(trim(coalesce(reason_text,''))) NOT BETWEEN 1 AND 2000
    OR length(trim(coalesce(authority,''))) NOT BETWEEN 1 AND 250 THEN
    RAISE EXCEPTION 'Explicit authority and reason required' USING ERRCODE='22023';
   END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||h::text,0));
   INSERT INTO cloud_core.hospital_offboarding_requests(hospital_id,id,requested_by,request_id,reason,authority_reference)
   SELECT h,gen_random_uuid(),actor,p_request,trim(reason_text),trim(authority)
   WHERE NOT EXISTS(SELECT 1 FROM cloud_core.hospital_offboarding_requests WHERE hospital_id=h);
  END IF;
  SELECT jsonb_build_object('status',CASE WHEN v.hospital_id IS NULL THEN 'REQUESTED' ELSE 'ACKNOWLEDGED' END,
   'requestedAt',r.requested_at,'reviewedAt',v.reviewed_at,'id',r.id) INTO result
   FROM cloud_core.hospital_offboarding_requests r LEFT JOIN cloud_core.hospital_offboarding_reviews v USING(hospital_id)
   WHERE r.hospital_id=h;
  result:=coalesce(result,jsonb_build_object('status','NONE'));
 ELSE RAISE EXCEPTION 'Unsupported action' USING ERRCODE='22023';
 END IF;
 PERFORM set_config('zakatech.native_admin',coalesce(prev_actor,''),true);
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION cloud_core.ops_queue(o uuid,x uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE prior text:=current_setting('zakatech.view',true); reviews jsonb:='[]'::jsonb;
BEGIN
 PERFORM cloud_core.require_overview_operator(o,x);
 IF EXISTS(SELECT 1 FROM cloud_core.platform_operators WHERE id=o AND active AND billing_enabled) THEN
  PERFORM set_config('zakatech.view','horama-pay',true);
  SELECT coalesce(jsonb_agg(r),'[]'::jsonb) INTO reviews FROM (
   SELECT h.slug,pr.reference,pr.transaction_reference,pr.amount_kobo::text AS amount_kobo,pr.reason,pr.recorded_at
   FROM cloud_core.horama_payment_reviews pr JOIN cloud_core.horama_charges c ON c.id=pr.charge_id
   JOIN cloud_core.hospitals h ON h.id=c.hospital_id
   JOIN cloud_core.hospital_onboarding b ON b.hospital_id=h.id
   WHERE b.operator_id IN (o,cloud_core.horama_automation()) ORDER BY pr.recorded_at DESC LIMIT 50
  ) r;
  PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 END IF;
 RETURN jsonb_build_object('paymentReviews',reviews,'requests',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT id,name,slug,email,plan,submitted,flag FROM cloud_core.facility_applications WHERE decision='PENDING' ORDER BY submitted LIMIT 50)q),
 'audit',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT slug,decision,reviewed,reason FROM cloud_core.facility_applications WHERE decision<>'PENDING' ORDER BY reviewed DESC LIMIT 20)q),
 'invoices',(SELECT coalesce(jsonb_agg(q),'[]') FROM (SELECT i.id,h.slug,i.hospital_id,i.amount_kobo::text,clock_timestamp()>=i.period_start+interval '168 hours' AS reactivation FROM cloud_core.subscription_invoices i JOIN cloud_core.hospitals h ON h.id=i.hospital_id WHERE i.operator_id IN (o,cloud_core.horama_automation()) AND i.superseded_by IS NULL AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id) ORDER BY i.period_start DESC LIMIT 50)q));
END $$;

-- Preserve the later plan-choice checks and every legacy billing projection.
CREATE OR REPLACE FUNCTION cloud_core.export_hospital_administration(p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.export_admin_identity(); h uuid:=cloud_core.context_hospital(); profile_data jsonb; settings jsonb; invoices jsonb; receipts jsonb; sub jsonb; hospital jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF p_request IS NULL THEN RAISE EXCEPTION 'Unique export request required' USING ERRCODE='22023';END IF;
 -- Scope and bounds: no patient/staff identifiers, credentials, clinical records or bank references.
 IF (SELECT count(*) FROM cloud_core.subscription_invoices WHERE hospital_id=h)>1200 OR (SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id=h)>1200 THEN RAISE EXCEPTION 'Large export requires reviewed pagination' USING ERRCODE='23505';END IF;
 SELECT jsonb_build_object('id',id,'slug',slug,'name',name,'status',status) INTO hospital FROM cloud_core.hospitals WHERE id=h;
 SELECT jsonb_build_object('revision',revision,'profile',profile) INTO profile_data FROM cloud_core.hospital_profiles WHERE hospital_id=h;
 SELECT coalesce(jsonb_object_agg(setting_key,setting_value),'{}'::jsonb) INTO settings FROM cloud_core.hospital_settings WHERE hospital_id=h;
 SELECT jsonb_build_object('planCode',plan_code,'status',status,'periodStart',period_start,'periodEnd',period_end) INTO sub FROM cloud_core.subscriptions WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('invoiceId',id,'planCode',plan_code,'periodStart',period_start,'periodEnd',period_end,'amountKobo',amount_kobo::text,'currency',currency,'issuedAt',issued_at,'supersededBy',superseded_by) ORDER BY period_start,id),'[]'::jsonb) INTO invoices FROM cloud_core.subscription_invoices WHERE hospital_id=h;
 SELECT coalesce(jsonb_agg(jsonb_build_object('receiptId',id,'invoiceId',invoice_id,'amountKobo',amount_kobo::text,'recordedAt',recorded_at) ORDER BY recorded_at,id),'[]'::jsonb) INTO receipts FROM cloud_core.subscription_receipts WHERE hospital_id=h;
 INSERT INTO cloud_core.hospital_export_events(hospital_id,request_id,identity_id,scope) VALUES(h,p_request,actor,'ADMINISTRATIVE_V1');
 RETURN jsonb_build_object('format','ADMINISTRATIVE_V1','exportedAt',clock_timestamp(),'hospital',hospital,'profile',profile_data,'settings',settings,'subscription',sub,'invoices',invoices,'receipts',receipts,'clinicalRecordsIncluded',false,'completeHospitalExport',false);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.read_hospital_admin_portal() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE actor uuid:=cloud_core.export_admin_identity();h uuid:=cloud_core.context_hospital(); hospital jsonb; profile jsonb; sub jsonb; staff jsonb; invoices jsonb; unpaid numeric; offboard jsonb; staff_total int; invoice_total int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Active linked hospital administrator required' USING ERRCODE='42501';END IF;
 SELECT jsonb_build_object('id',id,'name',name,'slug',slug,'status',status) INTO hospital FROM cloud_core.hospitals WHERE id=h;
 SELECT jsonb_build_object('revision',revision,'profile',p.profile) INTO profile FROM cloud_core.hospital_profiles p WHERE hospital_id=h;
 SELECT jsonb_build_object('planCode',s.plan_code,'status',cloud_core.commercial_status(s.status,s.period_end,now()),'periodEnd',s.period_end,'graceUntil',s.period_end+interval '168 hours') INTO sub FROM cloud_core.subscriptions s WHERE hospital_id=h;
 SELECT count(*) INTO staff_total FROM (SELECT DISTINCT staff_id FROM cloud_core.platform_staff_events WHERE hospital_id=h) q;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."staffId"),'[]'::jsonb) INTO staff FROM (
 SELECT DISTINCT ON(staff_id) staff_id AS "staffId",native_role AS role,action='LINKED' AS active FROM cloud_core.platform_staff_events WHERE hospital_id=h ORDER BY staff_id,recorded_at DESC,id DESC LIMIT 100
 ) q;
 SELECT count(*),coalesce(sum(i.amount_kobo) FILTER(WHERE r.id IS NULL AND i.superseded_by IS NULL),0) INTO invoice_total,unpaid FROM cloud_core.subscription_invoices i LEFT JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE i.hospital_id=h;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q."periodStart" DESC,q.id),'[]'::jsonb) INTO invoices FROM (
 SELECT i.id,i.plan_code AS "planCode",i.period_start AS "periodStart",i.period_end AS "periodEnd",i.amount_kobo::text AS "amountKobo",CASE WHEN i.superseded_by IS NOT NULL THEN 'SUPERSEDED' WHEN r.id IS NULL THEN 'UNPAID' ELSE 'PAYMENT_ATTESTED' END AS status,i.superseded_by AS "supersededBy",r.recorded_at AS "receiptRecordedAt"
 FROM cloud_core.subscription_invoices i LEFT JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE i.hospital_id=h ORDER BY i.period_start DESC,i.id LIMIT 24
 ) q;
 offboard:=cloud_core.read_hospital_offboarding();
 RETURN jsonb_build_object('hospital',hospital,'profile',profile,'subscription',coalesce(sub,jsonb_build_object('status','NOT_STARTED')),'staff',staff,'staffTotal',staff_total,'staffScope','OPERATOR_LINKED_STAFF_EVENTS_ONLY','invoices',invoices,'invoiceTotal',invoice_total,'unpaidKobo',unpaid::text,'offboarding',offboard,'clinicalDataIncluded',false,'bankVerifiedBySystem',false);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.prepare_monnify_sandbox(p_operator uuid,p_session uuid,p_hospital uuid,p_invoice uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session);i cloud_core.subscription_invoices%ROWTYPE;x cloud_core.monnify_sandbox_intents%ROWTYPE;c cloud_core.monnify_sandbox_confirmations%ROWTYPE;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||p_hospital::text,0));
 SELECT * INTO i FROM cloud_core.subscription_invoices WHERE id=p_invoice AND hospital_id=p_hospital;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE='P0002';END IF;
 IF i.superseded_by IS NOT NULL OR NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='ACTIVE') OR EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE invoice_id=i.id) OR clock_timestamp()>=i.period_start+interval '168 hours' THEN RAISE EXCEPTION 'Active unpaid current invoice required' USING ERRCODE='23505';END IF;
 SELECT * INTO x FROM cloud_core.monnify_sandbox_intents WHERE invoice_id=i.id;
 IF FOUND THEN
  SELECT * INTO c FROM cloud_core.monnify_sandbox_confirmations WHERE invoice_id=i.id;
  RETURN jsonb_build_object('invoiceId',i.id,'reference',x.payment_reference,'amountKobo',x.amount_kobo::text,'transactionReference',c.transaction_reference,'checkoutUrl',CASE WHEN c.initialized_at+interval '40 minutes'>clock_timestamp() AND NOT EXISTS(SELECT 1 FROM cloud_core.monnify_sandbox_verified WHERE invoice_id=i.id) THEN c.checkout_url END,'newIntent',false,'sandbox',true);
 END IF;
 INSERT INTO cloud_core.monnify_sandbox_intents(invoice_id,hospital_id,amount_kobo,payment_reference,operator_id,session_id) VALUES(i.id,p_hospital,i.amount_kobo,'ZC-SBX-'||gen_random_uuid()::text,actor,p_session) RETURNING * INTO x;
 RETURN jsonb_build_object('invoiceId',i.id,'reference',x.payment_reference,'amountKobo',x.amount_kobo::text,'newIntent',true,'sandbox',true);
END $$;

CREATE OR REPLACE FUNCTION cloud_core.horama_sbx_pending(ref text) RETURNS SETOF jsonb
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
 SELECT jsonb_build_object('hospitalId',x.hospital_id,'invoiceId',x.invoice_id,
   'reference',x.payment_reference,'amountKobo',x.amount_kobo::text,'transactionReference',c.transaction_reference)
 FROM cloud_core.monnify_sandbox_intents x
 JOIN cloud_core.monnify_sandbox_confirmations c USING(invoice_id)
 JOIN cloud_core.subscription_invoices i ON i.id=x.invoice_id AND i.hospital_id=x.hospital_id
 WHERE current_database() IN ('zakatech_cloud_staging','zakatech_cloud_ci')
 AND cloud_core.provision_connection() AND (ref IS NULL OR x.payment_reference=ref)
 AND i.superseded_by IS NULL AND i.period_end>now() AND clock_timestamp()<i.period_start+interval '168 hours' AND NOT EXISTS
 (SELECT 1 FROM cloud_core.horama_sandbox_periods p WHERE p.invoice_id=x.invoice_id)
 ORDER BY random() LIMIT 20
$$;

CREATE OR REPLACE FUNCTION cloud_core.horama_sbx_paid(h uuid,i uuid,r text,t text,a bigint) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci')
 OR cloud_core.provision_connection() IS NOT TRUE THEN RETURN false; END IF;
 INSERT INTO cloud_core.horama_sandbox_periods(invoice_id,hospital_id,amount_kobo)
 SELECT x.invoice_id,x.hospital_id,x.amount_kobo FROM cloud_core.monnify_sandbox_intents x
 JOIN cloud_core.monnify_sandbox_confirmations c USING(invoice_id)
 JOIN cloud_core.subscription_invoices inv ON inv.id=x.invoice_id AND inv.hospital_id=x.hospital_id
 WHERE inv.superseded_by IS NULL AND clock_timestamp()<inv.period_start+interval '168 hours' AND EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') AND x.invoice_id=i AND x.hospital_id=h AND x.payment_reference=r
 AND c.transaction_reference=t AND x.amount_kobo=a
 ON CONFLICT(invoice_id) DO NOTHING;
 RETURN FOUND;
END $$;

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
      WHERE p.hospital_id=h AND i.superseded_by IS NULL AND i.period_start<=now() AND i.period_end>now();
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

COMMIT;
