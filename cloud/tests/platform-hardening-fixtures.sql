\set ON_ERROR_STOP on
-- Disposable CI: a separately created historical subscription for the existing synthetic platform-68 fixture,
-- whose previous platform audit established it had no subscription. No production backdating function.
DO $$ DECLARE h uuid;i uuid:=gen_random_uuid(); ends timestamptz:=date_trunc('day',now() AT TIME ZONE 'Africa/Lagos') AT TIME ZONE 'Africa/Lagos'; starts timestamptz:=((ends AT TIME ZONE 'Africa/Lagos')-interval '1 month') AT TIME ZONE 'Africa/Lagos';
BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-platform-68';
 IF h IS NULL OR EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h) THEN RAISE EXCEPTION 'Invalid renewal fixture';END IF;
 INSERT INTO cloud_core.subscription_invoices(id,hospital_id,plan_code,period_start,period_end,amount_kobo,request_id,operator_id,session_id) VALUES(i,h,'SYNTHETIC_V1',starts,ends,120000,gen_random_uuid(),'60000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001');
 INSERT INTO cloud_core.subscription_receipts(id,invoice_id,hospital_id,amount_kobo,request_id,bank_reference,review_reference,operator_id,session_id) VALUES(gen_random_uuid(),i,h,120000,gen_random_uuid(),'SYN-HISTORICAL-76','Synthetic historical invoice fixture','60000000-0000-4000-8000-000000000001','61000000-0000-4000-8000-000000000001');
 INSERT INTO cloud_core.subscriptions(hospital_id,plan_code,status,period_start,period_end) VALUES(h,'SYNTHETIC_V1','ACTIVE',starts,ends);
END $$;
INSERT INTO cloud_core.sessions(id,identity_id,expires_at,revoked_at) VALUES('30000000-0000-4000-8000-000000000176','20000000-0000-4000-8000-000000000167',now()+interval '1 hour',now());
