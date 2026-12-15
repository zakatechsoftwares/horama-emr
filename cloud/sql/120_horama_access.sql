-- Staging evidence only. No receipt, payment or clinical write privileges for the API.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.horama_sandbox_periods (
 invoice_id uuid PRIMARY KEY REFERENCES cloud_core.monnify_sandbox_confirmations(invoice_id),
 hospital_id uuid NOT NULL, amount_kobo bigint NOT NULL,
 verified_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(invoice_id,hospital_id,amount_kobo)
 REFERENCES cloud_core.subscription_invoices(id,hospital_id,amount_kobo)
);
ALTER TABLE cloud_core.horama_sandbox_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.horama_sandbox_periods FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.horama_sandbox_periods FROM PUBLIC,zak_horama_api,zak_cloud_provision,zak_cloud_runtime;
CREATE POLICY worker_read ON cloud_core.horama_sandbox_periods FOR SELECT TO zak_cloud_owner
 USING(cloud_core.provision_connection());
CREATE POLICY worker_insert ON cloud_core.horama_sandbox_periods FOR INSERT TO zak_cloud_owner
 WITH CHECK(cloud_core.provision_connection() AND current_database() IN ('zakatech_cloud_staging','zakatech_cloud_ci'));

-- The signed webhook is only a wake-up signal. The operator independently queries Monnify.
CREATE FUNCTION cloud_core.horama_sbx_pending(ref text) RETURNS SETOF jsonb
 LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
 SELECT jsonb_build_object('hospitalId',x.hospital_id,'invoiceId',x.invoice_id,
   'reference',x.payment_reference,'amountKobo',x.amount_kobo::text,'transactionReference',c.transaction_reference)
 FROM cloud_core.monnify_sandbox_intents x
 JOIN cloud_core.monnify_sandbox_confirmations c USING(invoice_id)
 JOIN cloud_core.subscription_invoices i ON i.id=x.invoice_id AND i.hospital_id=x.hospital_id
 WHERE current_database() IN ('zakatech_cloud_staging','zakatech_cloud_ci')
 AND cloud_core.provision_connection() AND (ref IS NULL OR x.payment_reference=ref)
 AND i.period_end>now() AND NOT EXISTS
 (SELECT 1 FROM cloud_core.horama_sandbox_periods p WHERE p.invoice_id=x.invoice_id)
 ORDER BY random() LIMIT 20
$$;

CREATE FUNCTION cloud_core.horama_sbx_paid(h uuid,i uuid,r text,t text,a bigint) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
BEGIN
 IF current_database() NOT IN ('zakatech_cloud_staging','zakatech_cloud_ci')
 OR cloud_core.provision_connection() IS NOT TRUE THEN RETURN false; END IF;
 INSERT INTO cloud_core.horama_sandbox_periods(invoice_id,hospital_id,amount_kobo)
 SELECT x.invoice_id,x.hospital_id,x.amount_kobo FROM cloud_core.monnify_sandbox_intents x
 JOIN cloud_core.monnify_sandbox_confirmations c USING(invoice_id)
 WHERE x.invoice_id=i AND x.hospital_id=h AND x.payment_reference=r
 AND c.transaction_reference=t AND x.amount_kobo=a
 ON CONFLICT(invoice_id) DO NOTHING;
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_sbx_pending(text),cloud_core.horama_sbx_paid(uuid,uuid,text,text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_sbx_pending(text),cloud_core.horama_sbx_paid(uuid,uuid,text,text,bigint) TO zak_cloud_provision;

CREATE POLICY access_hospital ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner
 USING(current_setting('zakatech.view',true)='horama-access' AND id=cloud_core.context_hospital());
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['subscriptions','subscription_invoices','horama_sandbox_periods'] LOOP
 EXECUTE format('CREATE POLICY access_period ON cloud_core.%I FOR SELECT TO zak_cloud_owner
 USING(current_setting(''zakatech.view'',true)=''horama-access'' AND hospital_id=cloud_core.context_hospital())',t);
 END LOOP;
END $$;

CREATE FUNCTION cloud_core.horama_access(sandbox boolean) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE
 h uuid:=cloud_core.context_hospital(); prior text:=current_setting('zakatech.view',true);
 state text; begins timestamptz; ends timestamptz; test_end timestamptz; created timestamptz;
BEGIN
 IF h IS NULL THEN RETURN NULL; END IF;
 PERFORM set_config('zakatech.view','horama-access',true);
 SELECT created_at INTO created FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE';
 IF NOT FOUND THEN
   state:='UNAVAILABLE';
 ELSE
   SELECT status,period_start,period_end INTO state,begins,ends FROM cloud_core.subscriptions WHERE hospital_id=h;
   IF sandbox AND current_database() IN ('zakatech_cloud_staging','zakatech_cloud_ci')
      AND coalesce(state,'') NOT IN ('CANCELLED','PAST_DUE') THEN
     SELECT max(i.period_end) INTO test_end FROM cloud_core.horama_sandbox_periods p
      JOIN cloud_core.subscription_invoices i ON i.id=p.invoice_id AND i.hospital_id=p.hospital_id
      WHERE p.hospital_id=h AND i.period_start<=now() AND i.period_end>now();
     IF test_end IS NOT NULL AND (ends IS NULL OR test_end>ends OR begins>now()) THEN
       state:='SANDBOX'; begins:=now(); ends:=test_end;
     END IF;
   END IF;
   state:=CASE WHEN begins>now() THEN 'FUTURE'
     WHEN state='SANDBOX' THEN state
     ELSE cloud_core.commercial_status(state,ends,now()) END;
 END IF;
 PERFORM set_config('zakatech.view',coalesce(prior,''),true);
 RETURN jsonb_build_object('status',state,'end',ends,'created',created,'asOf',now());
END $$;
REVOKE ALL ON FUNCTION cloud_core.horama_access(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_access(boolean) TO zak_horama_api;
COMMIT;
