-- 078: Sandbox evidence only; never writes commercial subscription receipts or clinical invoices.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.monnify_sandbox_intents(
 invoice_id uuid PRIMARY KEY,hospital_id uuid NOT NULL,amount_kobo bigint NOT NULL,
 payment_reference text NOT NULL UNIQUE,operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),
 session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(invoice_id,hospital_id,amount_kobo) REFERENCES cloud_core.subscription_invoices(id,hospital_id,amount_kobo),
 CHECK(payment_reference ~ '^ZC-SBX-[0-9a-f-]{36}$')
);
CREATE TABLE cloud_core.monnify_sandbox_confirmations(
 invoice_id uuid PRIMARY KEY REFERENCES cloud_core.monnify_sandbox_intents(invoice_id),transaction_reference text NOT NULL UNIQUE,
 checkout_url text NOT NULL CHECK(checkout_url LIKE 'https://sandbox.sdk.monnify.com/checkout/%'),
 initialized_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE cloud_core.monnify_sandbox_verified(
 invoice_id uuid PRIMARY KEY REFERENCES cloud_core.monnify_sandbox_confirmations(invoice_id),verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id)
);
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['monnify_sandbox_intents','monnify_sandbox_confirmations','monnify_sandbox_verified'] LOOP
 EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision,zak_cloud_auth',t);
 EXECUTE format('CREATE POLICY sandbox_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection())',t);
 EXECUTE format('CREATE POLICY sandbox_insert ON cloud_core.%I FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection())',t);
 END LOOP;END $$;
CREATE FUNCTION cloud_core.prepare_monnify_sandbox(p_operator uuid,p_session uuid,p_hospital uuid,p_invoice uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session);i cloud_core.subscription_invoices%ROWTYPE;x cloud_core.monnify_sandbox_intents%ROWTYPE;c cloud_core.monnify_sandbox_confirmations%ROWTYPE;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:subscription:'||p_hospital::text,0));
 SELECT * INTO i FROM cloud_core.subscription_invoices WHERE id=p_invoice AND hospital_id=p_hospital;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found' USING ERRCODE='P0002';END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status='ACTIVE') OR EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE invoice_id=i.id) OR clock_timestamp()>=i.period_start+interval '168 hours' THEN RAISE EXCEPTION 'Active unpaid current invoice required' USING ERRCODE='23505';END IF;
 SELECT * INTO x FROM cloud_core.monnify_sandbox_intents WHERE invoice_id=i.id;
 IF FOUND THEN
  SELECT * INTO c FROM cloud_core.monnify_sandbox_confirmations WHERE invoice_id=i.id;
  RETURN jsonb_build_object('invoiceId',i.id,'reference',x.payment_reference,'amountKobo',x.amount_kobo::text,'transactionReference',c.transaction_reference,'checkoutUrl',CASE WHEN c.initialized_at+interval '40 minutes'>clock_timestamp() AND NOT EXISTS(SELECT 1 FROM cloud_core.monnify_sandbox_verified WHERE invoice_id=i.id) THEN c.checkout_url END,'newIntent',false,'sandbox',true);
 END IF;
 INSERT INTO cloud_core.monnify_sandbox_intents(invoice_id,hospital_id,amount_kobo,payment_reference,operator_id,session_id) VALUES(i.id,p_hospital,i.amount_kobo,'ZC-SBX-'||gen_random_uuid()::text,actor,p_session) RETURNING * INTO x;
 RETURN jsonb_build_object('invoiceId',i.id,'reference',x.payment_reference,'amountKobo',x.amount_kobo::text,'newIntent',true,'sandbox',true);
END $$;
CREATE FUNCTION cloud_core.confirm_monnify_sandbox(p_operator uuid,p_session uuid,p_hospital uuid,p_invoice uuid,p_reference text,p_transaction text,p_url text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session);x cloud_core.monnify_sandbox_intents%ROWTYPE;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF coalesce(p_transaction,'') !~ '^MNFY[|][A-Za-z0-9|_-]{1,220}$' OR coalesce(p_url,'') NOT LIKE 'https://sandbox.sdk.monnify.com/checkout/%' OR length(p_url)>2048 THEN RAISE EXCEPTION 'Invalid sandbox response' USING ERRCODE='22023';END IF;
 SELECT * INTO x FROM cloud_core.monnify_sandbox_intents WHERE invoice_id=p_invoice AND hospital_id=p_hospital AND payment_reference=p_reference;
 IF NOT FOUND THEN RAISE EXCEPTION 'Sandbox intent not found' USING ERRCODE='P0002';END IF;
 INSERT INTO cloud_core.monnify_sandbox_confirmations(invoice_id,transaction_reference,checkout_url) VALUES(x.invoice_id,p_transaction,p_url);
 RETURN jsonb_build_object('invoiceId',x.invoice_id,'reference',x.payment_reference,'transactionReference',p_transaction,'checkoutUrl',p_url,'amountKobo',x.amount_kobo::text,'sandbox',true);
END $$;
CREATE FUNCTION cloud_core.read_monnify_sandbox(p_operator uuid,p_session uuid,p_hospital uuid,p_invoice uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session);v jsonb;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 SELECT jsonb_build_object('invoiceId',x.invoice_id,'reference',x.payment_reference,'amountKobo',x.amount_kobo::text,'transactionReference',c.transaction_reference,'verified',EXISTS(SELECT 1 FROM cloud_core.monnify_sandbox_verified q WHERE q.invoice_id=x.invoice_id),'sandbox',true) INTO v FROM cloud_core.monnify_sandbox_intents x JOIN cloud_core.monnify_sandbox_confirmations c ON c.invoice_id=x.invoice_id WHERE x.invoice_id=p_invoice AND x.hospital_id=p_hospital;
 IF NOT FOUND THEN RAISE EXCEPTION 'Initialized sandbox checkout not found' USING ERRCODE='P0002';END IF;
 RETURN v;
END $$;
CREATE FUNCTION cloud_core.record_monnify_sandbox_verified(p_operator uuid,p_session uuid,p_hospital uuid,p_invoice uuid,p_reference text,p_transaction text,p_amount bigint) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session);x cloud_core.monnify_sandbox_intents%ROWTYPE;n int;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 SELECT i.* INTO x FROM cloud_core.monnify_sandbox_intents i JOIN cloud_core.monnify_sandbox_confirmations c ON c.invoice_id=i.invoice_id WHERE i.invoice_id=p_invoice AND i.hospital_id=p_hospital AND i.payment_reference=p_reference AND c.transaction_reference=p_transaction AND i.amount_kobo=p_amount;
 IF NOT FOUND THEN RAISE EXCEPTION 'Exact sandbox payment identity and amount required' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_core.monnify_sandbox_verified(invoice_id,operator_id,session_id) VALUES(x.invoice_id,actor,p_session) ON CONFLICT(invoice_id) DO NOTHING;GET DIAGNOSTICS n=ROW_COUNT;
 RETURN jsonb_build_object('invoiceId',x.invoice_id,'sandboxVerified',true,'replayed',n=0,'commercialReceiptCreated',false,'subscriptionActivated',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.prepare_monnify_sandbox(uuid,uuid,uuid,uuid),cloud_core.confirm_monnify_sandbox(uuid,uuid,uuid,uuid,text,text,text),cloud_core.read_monnify_sandbox(uuid,uuid,uuid,uuid),cloud_core.record_monnify_sandbox_verified(uuid,uuid,uuid,uuid,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.prepare_monnify_sandbox(uuid,uuid,uuid,uuid),cloud_core.confirm_monnify_sandbox(uuid,uuid,uuid,uuid,text,text,text),cloud_core.read_monnify_sandbox(uuid,uuid,uuid,uuid),cloud_core.record_monnify_sandbox_verified(uuid,uuid,uuid,uuid,text,text,bigint) TO zak_cloud_provision;
COMMIT;
