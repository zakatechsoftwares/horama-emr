BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.platform_staff_events ALTER COLUMN operator_id DROP NOT NULL, ALTER COLUMN session_id DROP NOT NULL,
 ADD COLUMN invited_by uuid REFERENCES cloud_core.identities(id),
 ADD CONSTRAINT event_actor CHECK ((invited_by IS NULL AND operator_id IS NOT NULL AND session_id IS NOT NULL) OR (invited_by IS NOT NULL AND operator_id IS NULL AND session_id IS NULL AND action='LINKED' AND native_role IN ('NURSE','DOCTOR','RECEPTIONIST')));
ALTER TABLE cloud_core.auth_invitations ALTER COLUMN operator_id DROP NOT NULL, ALTER COLUMN operator_session_id DROP NOT NULL,
 ADD COLUMN invited_by uuid REFERENCES cloud_core.identities(id),
 ADD CONSTRAINT invitation_actor CHECK ((invited_by IS NULL AND operator_id IS NOT NULL AND operator_session_id IS NOT NULL) OR (invited_by IS NOT NULL AND operator_id IS NULL AND operator_session_id IS NULL));
CREATE POLICY self_identity_insert ON cloud_core.identities FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.export_admin_identity() IS NOT NULL AND active);
CREATE POLICY self_membership_insert ON cloud_core.memberships FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND role IN ('CLINICIAN','NURSE','STAFF') AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY self_native_insert ON cloud_emr.users FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND role IN ('NURSE','DOCTOR','RECEPTIONIST') AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY self_link_insert ON cloud_core.staff_links FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY self_event_insert ON cloud_core.platform_staff_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND invited_by=cloud_core.export_admin_identity());
CREATE POLICY self_invite_insert ON cloud_core.auth_invitations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND invited_by=cloud_core.export_admin_identity());
CREATE POLICY self_invite_read ON cloud_core.auth_invitations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND invited_by IS NOT NULL AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY self_invite_update ON cloud_core.auth_invitations FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND invited_by IS NOT NULL AND consumed_at IS NULL AND revoked_at IS NULL AND cloud_core.export_admin_identity() IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND invited_by IS NOT NULL AND revoked_at IS NOT NULL AND consumed_at IS NULL);
CREATE FUNCTION cloud_core.admin_invite(p_first text,p_last text,p_email text,p_role text,p_staff text,p_hash text,p_issuer text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();a uuid:=cloud_core.export_admin_identity();i uuid:=gen_random_uuid();s text:=gen_random_uuid()::text;deadline timestamptz:=clock_timestamp()+interval '24 hours';
BEGIN
 IF a IS NULL OR NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN RAISE EXCEPTION 'Active hospital administrator required' USING ERRCODE='42501';END IF;
 IF coalesce(p_hash,'') !~ '^[a-f0-9]{64}$' OR p_issuer IS NULL THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||h::text,0));
 IF p_staff IS NULL THEN
  IF coalesce(p_role,'') NOT IN ('NURSE','DOCTOR','RECEPTIONIST') OR length(trim(coalesce(p_first,''))) NOT BETWEEN 1 AND 80 OR length(trim(coalesce(p_last,''))) NOT BETWEEN 1 AND 80 OR coalesce(p_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' OR p_email<>lower(p_email) OR length(p_email)>254 THEN RAISE EXCEPTION 'Invalid details' USING ERRCODE='22023';END IF;
  INSERT INTO cloud_core.identities(id,email) VALUES(i,p_email);
  INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES(h,i,CASE p_role WHEN 'DOCTOR' THEN 'CLINICIAN' WHEN 'NURSE' THEN 'NURSE' ELSE 'STAFF' END);
  INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES(h,s,'ZC-'||s,p_email,'DISABLED-NOT-A-PASSWORD-HASH',trim(p_first),trim(p_last),p_role::cloud_emr."UserRole",now() AT TIME ZONE 'UTC');
  INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES(h,i,s);
  INSERT INTO cloud_core.platform_staff_events(id,request_id,hospital_id,identity_id,staff_id,action,native_role,reference,invited_by) VALUES(gen_random_uuid(),gen_random_uuid(),h,i,s,'LINKED',p_role,'Hospital administrator invitation',a);
 ELSE
  s:=p_staff;
  SELECT identity_id INTO i FROM cloud_core.platform_staff_events WHERE hospital_id=h AND staff_id=s AND invited_by IS NOT NULL;
  IF i IS NULL OR EXISTS(SELECT 1 FROM cloud_core.platform_staff_events WHERE hospital_id=h AND staff_id=s AND action='DEACTIVATED') OR cloud_core.staff_holds() ? s THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='P0002';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||i::text,0));
  UPDATE cloud_core.auth_invitations SET revoked_at=clock_timestamp() WHERE hospital_id=h AND identity_id=i AND invited_by IS NOT NULL AND consumed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation already accepted' USING ERRCODE='23505';END IF;
 END IF;
 INSERT INTO cloud_core.auth_invitations(id,hospital_id,identity_id,issuer,token_hash,invited_by,reference,expires_at) VALUES(gen_random_uuid(),h,i,p_issuer,p_hash,a,'Hospital admin Google enrollment',deadline);
 RETURN jsonb_build_object('staffId',s,'expires',deadline);
END $$;
CREATE FUNCTION cloud_core.admin_pending_invites() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
 SELECT coalesce(jsonb_object_agg(e.staff_id,jsonb_build_object('expires',v.expires_at,'expired',v.expires_at<=now())),'{}'::jsonb)
 FROM cloud_core.auth_invitations v JOIN cloud_core.platform_staff_events e USING(hospital_id,identity_id)
 WHERE v.hospital_id=cloud_core.context_hospital() AND e.invited_by IS NOT NULL AND v.invited_by IS NOT NULL AND v.consumed_at IS NULL AND v.revoked_at IS NULL AND cloud_core.export_admin_identity() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cloud_core.admin_invite(text,text,text,text,text,text,text),cloud_core.admin_pending_invites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.admin_invite(text,text,text,text,text,text,text),cloud_core.admin_pending_invites() TO zak_cloud_runtime;
CREATE TABLE cloud_core.plan_choices(seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,hospital_id uuid NOT NULL,actor uuid NOT NULL,code text NOT NULL REFERENCES cloud_core.platform_plan_versions(code),selected_at timestamptz NOT NULL DEFAULT clock_timestamp(),FOREIGN KEY(hospital_id,actor) REFERENCES cloud_core.memberships(hospital_id,identity_id));
CREATE INDEX choice_latest ON cloud_core.plan_choices(hospital_id,seq DESC);
ALTER TABLE cloud_core.plan_choices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.plan_choices FORCE ROW LEVEL SECURITY;
CREATE POLICY choice_read ON cloud_core.plan_choices FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() OR (hospital_id=cloud_core.context_hospital() AND cloud_core.export_admin_identity() IS NOT NULL));
CREATE POLICY choice_insert ON cloud_core.plan_choices FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor=cloud_core.export_admin_identity());
CREATE POLICY admin_version_read ON cloud_core.platform_plan_versions FOR SELECT TO zak_cloud_owner USING(cloud_core.export_admin_identity() IS NOT NULL);
CREATE POLICY admin_price_read ON cloud_core.plans FOR SELECT TO zak_cloud_owner USING(active AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE FUNCTION cloud_core.admin_plans(p_code text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE h uuid:=cloud_core.context_hospital();a uuid:=cloud_core.export_admin_identity();options jsonb;selected text;
BEGIN
 IF a IS NULL THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501';END IF;
 IF p_code IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||h::text,0));END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('code',code,'name',name,'kobo',monthly_minor_units::text) ORDER BY monthly_minor_units,code),'[]'::jsonb) INTO options FROM (SELECT DISTINCT ON(v.family) p.code,p.name,p.monthly_minor_units FROM cloud_core.platform_plan_versions v JOIN cloud_core.plans p ON p.code=v.code WHERE p.active AND p.monthly_minor_units=v.monthly_kobo ORDER BY v.family,v.revision DESC) q;
 SELECT code INTO selected FROM cloud_core.plan_choices WHERE hospital_id=h ORDER BY seq DESC LIMIT 1;
 IF p_code IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(options) t WHERE t->>'code'=p_code) THEN RAISE EXCEPTION 'Unavailable plan' USING ERRCODE='22023';END IF;
  IF (cloud_core.read_hospital_admin_portal()->>'unpaidKobo')::numeric>0 THEN RAISE EXCEPTION 'Open invoice' USING ERRCODE='23505';END IF;
  IF selected IS DISTINCT FROM p_code THEN INSERT INTO cloud_core.plan_choices(hospital_id,actor,code) VALUES(h,a,p_code);END IF;
  selected:=p_code;
 END IF;
 RETURN jsonb_build_object('plans',options,'selection',selected);
END $$;
REVOKE ALL ON FUNCTION cloud_core.admin_plans(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.admin_plans(text) TO zak_cloud_runtime;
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
 plan:=coalesce((SELECT code FROM cloud_core.plan_choices WHERE hospital_id=p_hospital ORDER BY seq DESC LIMIT 1),plan);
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
 IF FOUND AND (s.status<>'ACTIVE' OR s.period_end<>i.period_start OR (s.plan_code<>i.plan_code AND i.plan_code IS DISTINCT FROM (SELECT code FROM cloud_core.plan_choices WHERE hospital_id=p_hospital ORDER BY seq DESC LIMIT 1))) THEN RAISE EXCEPTION 'Subscription period conflict' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.subscription_receipts(id,invoice_id,hospital_id,amount_kobo,request_id,bank_reference,review_reference,operator_id,session_id) VALUES(rid,i.id,p_hospital,p_amount,p_req,trim(p_bank),trim(p_review),actor,p_session);
 INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end) VALUES(p_hospital,i.plan_code,'ACTIVE',i.period_start,i.period_end) ON CONFLICT(hospital_id) DO UPDATE SET plan_code=excluded.plan_code,status='ACTIVE',period_start=excluded.period_start,period_end=excluded.period_end,updated_at=now();
 RETURN jsonb_build_object('receiptId',rid,'invoiceId',i.id,'amountKobo',p_amount::text,'replayed',false,'bankVerifiedBySystem',false,'paymentAttested',true,'periodEnd',i.period_end);
END $$;
COMMIT;
