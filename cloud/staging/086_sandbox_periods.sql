-- Dedicated Cloud staging installation only. Sandbox periods never grant clinical access.
BEGIN;
DO $$ BEGIN IF current_database()<>'zakatech_cloud_staging' THEN RAISE EXCEPTION 'Wrong target'; END IF; END $$;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.sandbox_periods(
 invoice_id uuid PRIMARY KEY REFERENCES cloud_core.monnify_sandbox_confirmations(invoice_id),
 activated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE cloud_core.sandbox_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.sandbox_periods FORCE ROW LEVEL SECURITY;
CREATE POLICY sbx_worker ON cloud_core.sandbox_periods TO zak_cloud_owner USING(cloud_core.provision_connection()) WITH CHECK(cloud_core.provision_connection());
CREATE FUNCTION cloud_core.sbx_pending(ref text) RETURNS SETOF jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
 SELECT jsonb_build_object('reference',x.payment_reference,'invoiceId',x.invoice_id,'hospitalId',x.hospital_id,'transactionReference',c.transaction_reference,'amountKobo',x.amount_kobo::text)
 FROM cloud_core.monnify_sandbox_intents x JOIN cloud_core.monnify_sandbox_confirmations c USING(invoice_id)
 JOIN cloud_core.subscription_invoices i ON i.id=x.invoice_id
 WHERE (ref IS NULL OR ref=x.payment_reference) AND c.initialized_at>now()-interval '48 hours'
 AND now()<i.period_end AND NOT EXISTS(SELECT FROM cloud_core.sandbox_periods p WHERE p.invoice_id=x.invoice_id)
 ORDER BY random() LIMIT 10
$$;
CREATE FUNCTION cloud_core.sbx_paid(h uuid,iid uuid,ref text,tr text,amt bigint) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 INSERT INTO cloud_core.sandbox_periods(invoice_id)
 SELECT x.invoice_id FROM cloud_core.monnify_sandbox_intents x JOIN cloud_core.monnify_sandbox_confirmations c USING(invoice_id)
 JOIN cloud_core.subscription_invoices i ON i.id=x.invoice_id
 WHERE x.hospital_id=h AND x.invoice_id=iid AND x.payment_reference=ref AND c.transaction_reference=tr AND x.amount_kobo=amt AND amt>0
 AND now()>=i.period_start AND now()<i.period_end AND c.initialized_at>now()-interval '48 hours'
 ON CONFLICT DO NOTHING;
 RETURN FOUND;
END $$;
CREATE FUNCTION cloud_core.sbx_status(h uuid) RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
 SELECT cloud_core.commercial_status(CASE WHEN max(i.period_end) IS NOT NULL THEN 'ACTIVE' END,max(i.period_end),now())
 FROM cloud_core.sandbox_periods p JOIN cloud_core.subscription_invoices i ON i.id=p.invoice_id WHERE i.hospital_id=h
$$;
REVOKE ALL ON FUNCTION cloud_core.sbx_pending(text),cloud_core.sbx_paid(uuid,uuid,text,text,bigint),cloud_core.sbx_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.sbx_pending(text),cloud_core.sbx_paid(uuid,uuid,text,text,bigint),cloud_core.sbx_status(uuid) TO zak_ops_provision;
COMMIT;