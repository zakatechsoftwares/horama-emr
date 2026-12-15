-- Phase 076: post-platform hardening, additive only to isolated Cloud database.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
-- Core administrative reads must require a live session, not merely a membership.
CREATE POLICY core_membership_live_session ON cloud_core.memberships AS RESTRICTIVE FOR SELECT TO zak_cloud_runtime USING(cloud_core.live_session());
CREATE POLICY core_profile_live_session ON cloud_core.hospital_profiles AS RESTRICTIVE FOR SELECT TO zak_cloud_runtime USING(cloud_core.clinical_access());
CREATE POLICY core_settings_active_insert ON cloud_core.hospital_settings AS RESTRICTIVE FOR INSERT TO zak_cloud_runtime WITH CHECK(cloud_core.clinical_access('HOSPITAL_ADMIN') AND EXISTS(SELECT 1 FROM cloud_core.hospitals h WHERE h.id=hospital_settings.hospital_id AND h.status='ACTIVE'));
CREATE POLICY core_settings_active_update ON cloud_core.hospital_settings AS RESTRICTIVE FOR UPDATE TO zak_cloud_runtime USING(cloud_core.clinical_access('HOSPITAL_ADMIN') AND EXISTS(SELECT 1 FROM cloud_core.hospitals h WHERE h.id=hospital_settings.hospital_id AND h.status='ACTIVE')) WITH CHECK(cloud_core.clinical_access('HOSPITAL_ADMIN') AND EXISTS(SELECT 1 FROM cloud_core.hospitals h WHERE h.id=hospital_settings.hospital_id AND h.status='ACTIVE'));
-- Remove obsolete permissive role policies, not merely schema access.
DO $$ DECLARE r record; BEGIN
 FOR r IN SELECT n.nspname,c.relname,p.polname FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('cloud_core','cloud_emr','cloud_clinical') AND p.polroles=ARRAY[(SELECT oid FROM pg_roles WHERE rolname='zak_cloud_control')]::oid[] LOOP
  EXECUTE format('DROP POLICY %I ON %I.%I',r.polname,r.nspname,r.relname);
 END LOOP;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cloud_core,cloud_emr,cloud_clinical FROM zak_cloud_control;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA cloud_core,cloud_emr,cloud_clinical FROM zak_cloud_control;
-- Correct replay flags and enforce same half-open 168-hour grace boundary as commercial status.
CREATE OR REPLACE FUNCTION cloud_core.request_hospital_provisioning(p_operator uuid,p_session uuid,p_request uuid,p_slug text,p_name text,p_email text,p_plan text,p_reference text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); hid uuid:=gen_random_uuid(); existing cloud_core.hospital_onboarding%ROWTYPE; current_status text;
BEGIN
 IF p_request IS NULL OR coalesce(p_slug,'') !~ '^[a-z0-9][a-z0-9-]{1,62}$' OR p_slug IN ('admin','api','app','www','cloud','platform','support','login','auth','billing') OR length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 200 OR p_email IS NULL OR length(p_email)>254 OR p_email<>lower(trim(p_email)) OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' OR length(trim(coalesce(p_plan,''))) NOT BETWEEN 1 AND 80 OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 THEN RAISE EXCEPTION 'Valid hospital identity, contact, requested plan and review reference required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:onboarding:'||p_request::text,0));
 SELECT * INTO existing FROM cloud_core.hospital_onboarding WHERE request_id=p_request;
 IF FOUND THEN
  IF existing.operator_id<>actor OR existing.requested_slug<>p_slug OR existing.requested_name<>trim(p_name) OR existing.contact_email<>p_email OR existing.requested_plan_code<>p_plan OR existing.verification_reference<>trim(p_reference) THEN RAISE EXCEPTION 'Provisioning request already used' USING ERRCODE='23505';END IF;
  SELECT status INTO current_status FROM cloud_core.hospitals WHERE id=existing.hospital_id;
  RETURN jsonb_build_object('hospitalId',existing.hospital_id,'slug',existing.requested_slug,'status',current_status,'replayed',true,'administratorCreated',EXISTS(SELECT 1 FROM cloud_core.memberships m WHERE m.hospital_id=existing.hospital_id AND m.role='HOSPITAL_ADMIN' AND m.active),'subscriptionCreated',EXISTS(SELECT 1 FROM cloud_core.subscriptions s WHERE s.hospital_id=existing.hospital_id));
 END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.plans WHERE code=p_plan AND active) THEN RAISE EXCEPTION 'Requested plan unavailable' USING ERRCODE='22023';END IF;
 INSERT INTO cloud_core.hospitals(id,slug,name,status) VALUES(hid,p_slug,trim(p_name),'PROVISIONING');
 INSERT INTO cloud_core.hospital_onboarding(hospital_id,request_id,operator_id,requested_slug,requested_name,contact_email,requested_plan_code,verification_reference) VALUES(hid,p_request,actor,p_slug,trim(p_name),p_email,p_plan,trim(p_reference));
 INSERT INTO cloud_core.platform_onboarding_audit(id,operator_id,session_id,hospital_id,request_id,action) VALUES(gen_random_uuid(),actor,p_session,hid,p_request,'HOSPITAL_PROVISIONING_REQUESTED');
 RETURN jsonb_build_object('hospitalId',hid,'slug',p_slug,'status','PROVISIONING','replayed',false,'administratorCreated',false,'subscriptionCreated',false);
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
 IF EXISTS(SELECT 1 FROM cloud_core.subscription_invoices i WHERE i.hospital_id=p_hospital AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id)) THEN RAISE EXCEPTION 'Unpaid invoice already exists' USING ERRCODE='23505';END IF;
 SELECT v.monthly_kobo INTO price FROM cloud_core.platform_plan_versions v JOIN cloud_core.plans p ON p.code=v.code AND p.monthly_minor_units=v.monthly_kobo WHERE v.code=plan AND p.active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Approved versioned plan required' USING ERRCODE='23505';END IF;
 starts:=p_start::timestamp AT TIME ZONE 'Africa/Lagos';ends:=(p_start+interval '1 month') AT TIME ZONE 'Africa/Lagos';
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
 IF EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE invoice_id=i.id) OR NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='ACTIVE') OR clock_timestamp()>=i.period_start+interval '168 hours' THEN RAISE EXCEPTION 'Already settled, inactive or stale invoice requires review' USING ERRCODE='23505';END IF;
 SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=p_hospital;
 IF FOUND AND (s.status<>'ACTIVE' OR s.period_end<>i.period_start OR s.plan_code<>i.plan_code) THEN RAISE EXCEPTION 'Subscription period conflict' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.subscription_receipts(id,invoice_id,hospital_id,amount_kobo,request_id,bank_reference,review_reference,operator_id,session_id) VALUES(rid,i.id,p_hospital,p_amount,p_req,trim(p_bank),trim(p_review),actor,p_session);
 INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end) VALUES(p_hospital,i.plan_code,'ACTIVE',i.period_start,i.period_end) ON CONFLICT(hospital_id) DO UPDATE SET plan_code=excluded.plan_code,status='ACTIVE',period_start=excluded.period_start,period_end=excluded.period_end,updated_at=now();
 RETURN jsonb_build_object('receiptId',rid,'invoiceId',i.id,'amountKobo',p_amount::text,'replayed',false,'bankVerifiedBySystem',false,'paymentAttested',true,'periodEnd',i.period_end);
END $$;
COMMIT;
