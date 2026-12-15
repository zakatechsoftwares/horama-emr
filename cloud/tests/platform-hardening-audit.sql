\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-platform-68';
 IF (SELECT count(*) FROM cloud_core.subscription_invoices WHERE hospital_id=h)<>2 OR (SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id=h)<>2 OR NOT EXISTS(SELECT 1 FROM cloud_core.subscription_invoices i JOIN cloud_core.subscription_invoices j ON j.hospital_id=i.hospital_id AND j.period_start=i.period_end JOIN cloud_core.subscriptions s ON s.hospital_id=j.hospital_id AND s.period_start=j.period_start AND s.period_end=j.period_end WHERE i.hospital_id=h AND i.plan_code=j.plan_code AND j.amount_kobo=120000) THEN RAISE EXCEPTION 'Renewal ledger mismatch';END IF;
 IF EXISTS(SELECT 1 FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('cloud_core','cloud_emr','cloud_clinical') AND (SELECT oid FROM pg_roles WHERE rolname='zak_cloud_control')=ANY(p.polroles)) THEN RAISE EXCEPTION 'Old control RLS policy retained';END IF;
END $$;
