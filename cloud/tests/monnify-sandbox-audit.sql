\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-monnify-78';
 IF h IS NULL OR (SELECT count(*) FROM cloud_core.monnify_sandbox_intents WHERE hospital_id=h)<>1 OR (SELECT count(*) FROM cloud_core.monnify_sandbox_confirmations)<>1 OR (SELECT count(*) FROM cloud_core.monnify_sandbox_verified)<>1 THEN RAISE EXCEPTION 'Sandbox evidence mismatch';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.subscription_receipts WHERE hospital_id=h) OR EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h) THEN RAISE EXCEPTION 'Sandbox must not create commercial entitlement';END IF;
END $$;
