-- Subscription receivables, separate from patient invoices; manual external receipt attestation.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.subscription_invoices(
 id uuid PRIMARY KEY, hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),plan_code text NOT NULL REFERENCES cloud_core.platform_plan_versions(code),
 period_start timestamptz NOT NULL,period_end timestamptz NOT NULL CHECK(period_end>period_start),amount_kobo bigint NOT NULL CHECK(amount_kobo>0),currency text NOT NULL DEFAULT 'NGN' CHECK(currency='NGN'),
 request_id uuid NOT NULL UNIQUE,operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),
 issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(hospital_id,period_start),UNIQUE(id,hospital_id,amount_kobo)
);
CREATE TABLE cloud_core.subscription_receipts(
 id uuid PRIMARY KEY,invoice_id uuid NOT NULL UNIQUE,hospital_id uuid NOT NULL,amount_kobo bigint NOT NULL CHECK(amount_kobo>0),request_id uuid NOT NULL UNIQUE,
 bank_reference text NOT NULL UNIQUE CHECK(length(trim(bank_reference)) BETWEEN 1 AND 250),review_reference text NOT NULL CHECK(length(trim(review_reference)) BETWEEN 1 AND 250),
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(invoice_id,hospital_id,amount_kobo) REFERENCES cloud_core.subscription_invoices(id,hospital_id,amount_kobo)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['subscription_invoices','subscription_receipts'] LOOP
 EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision',t);
 EXECUTE format('CREATE POLICY provision_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection())',t);EXECUTE format('CREATE POLICY provision_insert ON cloud_core.%I FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection())',t);
 END LOOP;END $$;
CREATE POLICY subscription_provision_read ON cloud_core.subscriptions FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=subscriptions.hospital_id));
CREATE POLICY subscription_provision_insert ON cloud_core.subscriptions FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection() AND status='ACTIVE' AND EXISTS(SELECT 1 FROM cloud_core.subscription_invoices i JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE i.hospital_id=subscriptions.hospital_id AND i.plan_code=subscriptions.plan_code AND i.period_start=subscriptions.period_start AND i.period_end=subscriptions.period_end));
CREATE POLICY subscription_provision_update ON cloud_core.subscriptions FOR UPDATE TO zak_cloud_owner USING(cloud_core.provision_connection() AND EXISTS(SELECT 1 FROM cloud_core.hospital_onboarding o WHERE o.hospital_id=subscriptions.hospital_id)) WITH CHECK(cloud_core.provision_connection() AND status='ACTIVE' AND EXISTS(SELECT 1 FROM cloud_core.subscription_invoices i JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE i.hospital_id=subscriptions.hospital_id AND i.plan_code=subscriptions.plan_code AND i.period_start=subscriptions.period_start AND i.period_end=subscriptions.period_end));
CREATE FUNCTION cloud_core.issue_subscription_invoice(p_operator uuid,p_session uuid,p_hospital uuid,p_start date,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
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
  IF s.status<>'ACTIVE' OR p_start<>(s.period_end AT TIME ZONE 'Africa/Lagos')::date OR p_start>today OR p_start<today-7 THEN RAISE EXCEPTION 'Due contiguous renewal within grace period required' USING ERRCODE='23505';END IF;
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
CREATE FUNCTION cloud_core.attest_subscription_receipt(p_operator uuid,p_session uuid,p_hospital uuid,p_invoice uuid,p_amount bigint,p_bank text,p_review text,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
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
 IF EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE invoice_id=i.id) OR NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='ACTIVE') OR today>(i.period_start AT TIME ZONE 'Africa/Lagos')::date+7 THEN RAISE EXCEPTION 'Already settled, inactive or stale invoice requires review' USING ERRCODE='23505';END IF;
 SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=p_hospital;
 IF FOUND AND (s.status<>'ACTIVE' OR s.period_end<>i.period_start OR s.plan_code<>i.plan_code) THEN RAISE EXCEPTION 'Subscription period conflict' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.subscription_receipts(id,invoice_id,hospital_id,amount_kobo,request_id,bank_reference,review_reference,operator_id,session_id) VALUES(rid,i.id,p_hospital,p_amount,p_req,trim(p_bank),trim(p_review),actor,p_session);
 INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end) VALUES(p_hospital,i.plan_code,'ACTIVE',i.period_start,i.period_end) ON CONFLICT(hospital_id) DO UPDATE SET plan_code=excluded.plan_code,status='ACTIVE',period_start=excluded.period_start,period_end=excluded.period_end,updated_at=now();
 RETURN jsonb_build_object('receiptId',rid,'invoiceId',i.id,'amountKobo',p_amount::text,'replayed',false,'bankVerifiedBySystem',false,'paymentAttested',true,'periodEnd',i.period_end);
END $$;
REVOKE ALL ON FUNCTION cloud_core.issue_subscription_invoice(uuid,uuid,uuid,date,uuid),cloud_core.attest_subscription_receipt(uuid,uuid,uuid,uuid,bigint,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.issue_subscription_invoice(uuid,uuid,uuid,date,uuid),cloud_core.attest_subscription_receipt(uuid,uuid,uuid,uuid,bigint,text,text,uuid) TO zak_cloud_provision;
COMMIT;
