\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-platform-71';
 IF h IS NULL OR (SELECT count(*) FROM cloud_core.subscription_invoices WHERE hospital_id=h)<>1 OR (SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id=h)<>1 OR NOT EXISTS(SELECT 1 FROM cloud_core.subscriptions s JOIN cloud_core.subscription_invoices i ON i.hospital_id=s.hospital_id AND i.plan_code=s.plan_code AND i.period_start=s.period_start AND i.period_end=s.period_end JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE s.hospital_id=h AND s.status='ACTIVE' AND r.amount_kobo=120000) THEN RAISE EXCEPTION 'Subscription reconciliation mismatch';END IF;
 IF cloud_core.commercial_status('ACTIVE','2026-01-01T00:00:00Z','2025-12-31T23:59:59Z')<>'ACTIVE' OR cloud_core.commercial_status('ACTIVE','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')<>'GRACE' OR cloud_core.commercial_status('ACTIVE','2026-01-01T00:00:00Z','2026-01-08T00:00:00Z')<>'PAST_DUE' THEN RAISE EXCEPTION 'Grace boundary';END IF;
END $$;
