-- Computed commercial status; NEVER consulted by clinical authorization.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.commercial_status(p_status text,p_end timestamptz,p_now timestamptz) RETURNS text LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN p_status IS NULL THEN 'NOT_STARTED' WHEN p_status='CANCELLED' THEN 'CANCELLED' WHEN p_status='PAST_DUE' THEN 'PAST_DUE' WHEN p_end IS NULL THEN 'REVIEW_REQUIRED' WHEN p_now<p_end THEN p_status WHEN p_now<p_end+interval '168 hours' THEN 'GRACE' ELSE 'PAST_DUE' END
$$;
REVOKE ALL ON FUNCTION cloud_core.commercial_status(text,timestamptz,timestamptz) FROM PUBLIC;
CREATE FUNCTION cloud_core.read_subscription_status(p_operator uuid,p_session uuid,p_hospital uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_billing_operator(p_operator,p_session); s cloud_core.subscriptions%ROWTYPE; unpaid numeric;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 SELECT * INTO s FROM cloud_core.subscriptions WHERE hospital_id=p_hospital;
 SELECT coalesce(sum(i.amount_kobo),0) INTO unpaid FROM cloud_core.subscription_invoices i WHERE i.hospital_id=p_hospital AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id);
 RETURN jsonb_build_object('hospitalId',p_hospital,'status',cloud_core.commercial_status(s.status,s.period_end,now()),'planCode',s.plan_code,'periodStart',s.period_start,'periodEnd',s.period_end,'graceUntil',s.period_end+interval '168 hours','unpaidKobo',unpaid::text,'clinicalAccessChanged',false,'automaticChargeEnabled',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.read_subscription_status(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.read_subscription_status(uuid,uuid,uuid) TO zak_cloud_provision;
COMMIT;
