-- Exact commercial metrics, not profit, tax or bank-verified revenue.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.platform_subscription_metrics(p_operator uuid,p_session uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_overview_operator(p_operator,p_session); statuses jsonb; months jsonb; active_count int; total int; billed numeric; collected numeric; outstanding numeric; mrr numeric; staff_count int;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_core.platform_operators WHERE id=actor AND billing_enabled AND active) THEN RAISE EXCEPTION 'Financial overview privilege required' USING ERRCODE='42501';END IF;
 SELECT count(*),count(*) FILTER(WHERE h.status='ACTIVE') INTO total,active_count FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id;
 SELECT coalesce(jsonb_object_agg(x.status,x.n),'{}'::jsonb) INTO statuses FROM (SELECT cloud_core.commercial_status(s.status,s.period_end,now()) status,count(*) n FROM cloud_core.hospital_onboarding o LEFT JOIN cloud_core.subscriptions s ON s.hospital_id=o.hospital_id GROUP BY 1) x;
 SELECT coalesce(sum(amount_kobo),0) INTO billed FROM cloud_core.subscription_invoices;
 SELECT coalesce(sum(amount_kobo),0) INTO collected FROM cloud_core.subscription_receipts;
 outstanding:=billed-collected;
 SELECT coalesce(sum(v.monthly_kobo),0) INTO mrr FROM cloud_core.subscriptions s JOIN cloud_core.platform_plan_versions v ON v.code=s.plan_code JOIN cloud_core.hospitals h ON h.id=s.hospital_id WHERE h.status='ACTIVE' AND cloud_core.commercial_status(s.status,s.period_end,now())='ACTIVE';
 SELECT count(*) INTO staff_count FROM cloud_core.memberships m JOIN cloud_core.hospital_onboarding o ON o.hospital_id=m.hospital_id WHERE m.active;
 WITH calendar AS (SELECT generate_series(date_trunc('month',now() AT TIME ZONE 'Africa/Lagos')-interval '11 months',date_trunc('month',now() AT TIME ZONE 'Africa/Lagos'),interval '1 month') AS month_start),
 receipts AS (SELECT date_trunc('month',recorded_at AT TIME ZONE 'Africa/Lagos') AS month_start,sum(amount_kobo) amount FROM cloud_core.subscription_receipts GROUP BY 1)
 SELECT jsonb_agg(jsonb_build_object('month',to_char(c.month_start,'YYYY-MM'),'attestedReceiptsKobo',coalesce(r.amount,0)::text) ORDER BY c.month_start) INTO months FROM calendar c LEFT JOIN receipts r USING(month_start);
 RETURN jsonb_build_object('hospitalCount',total,'activeHospitalCount',active_count,'commercialStatuses',statuses,'activeMembershipCount',staff_count,'invoicedKobo',billed::text,'attestedReceiptsKobo',collected::text,'unpaidKobo',outstanding::text,'activeMonthlyContractKobo',mrr::text,'monthlyReceipts',months,'currency','NGN','bankVerifiedBySystem',false,'includesClinicalData',false);
END $$;
REVOKE ALL ON FUNCTION cloud_core.platform_subscription_metrics(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.platform_subscription_metrics(uuid,uuid) TO zak_cloud_provision;
COMMIT;
