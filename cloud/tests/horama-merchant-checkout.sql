-- Requires restricted zak_horama_api member and disposable hospital fixtures.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-checkout-a','CICA','ci-checkout-a@example.test','DISABLED-NOT-A-PASSWORD-HASH','Ada','Fictional','ADMIN',now());
INSERT INTO cloud_core.horama_merchant_connections(provider,encrypted_credential,updated_by)
 VALUES ('PAYSTACK','v1.fictional-encrypted-a','ci-checkout-a');
INSERT INTO cloud_core.horama_merchant_sandbox_intents(id,request_id,provider,purpose,connection_version,amount_kobo,created_by)
 SELECT '20000000-0000-4000-8000-000000000001','30000000-0000-4000-8000-000000000001','PAYSTACK','INVOICE',connection_version,12345,'ci-checkout-a'
 FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK';
INSERT INTO cloud_core.horama_merchant_sandbox_intents(id,request_id,provider,purpose,connection_version,amount_kobo,created_by)
 SELECT '20000000-0000-4000-8000-000000000002','30000000-0000-4000-8000-000000000002','PAYSTACK','WALLET_DEPOSIT',connection_version,12345,'ci-checkout-a'
 FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK';
DO $$
BEGIN
 IF (SELECT reference FROM cloud_core.horama_merchant_sandbox_intents WHERE id='20000000-0000-4000-8000-000000000001') <> 'ZAK-TEST-20000000-0000-4000-8000-000000000001' THEN RAISE EXCEPTION 'wrong reference'; END IF;
 BEGIN
 INSERT INTO cloud_core.horama_merchant_sandbox_intents(request_id,provider,purpose,connection_version,amount_kobo,created_by)
 SELECT '30000000-0000-4000-8000-000000000001','PAYSTACK','FAMILY_DEPOSIT',connection_version,12345,'ci-checkout-a'
 FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK';
 RAISE EXCEPTION 'Duplicate request allowed';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 INSERT INTO cloud_core.horama_merchant_sandbox_receipts(intent_id,provider,transaction_id,amount_kobo,verified_by)
 VALUES ('20000000-0000-4000-8000-000000000001','PAYSTACK','different-amount',12346,'ci-checkout-a');
 RAISE EXCEPTION 'Receipt amount mismatch accepted';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
INSERT INTO cloud_core.horama_merchant_sandbox_receipts(intent_id,provider,transaction_id,amount_kobo,verified_by)
 VALUES ('20000000-0000-4000-8000-000000000001','PAYSTACK','fictional-provider-transaction',12345,'ci-checkout-a');
UPDATE cloud_core.horama_merchant_sandbox_intents SET status='VERIFIED' WHERE id='20000000-0000-4000-8000-000000000001';
DO $$
BEGIN
 BEGIN
 INSERT INTO cloud_core.horama_merchant_sandbox_receipts(intent_id,provider,transaction_id,amount_kobo,verified_by)
 VALUES ('20000000-0000-4000-8000-000000000002','PAYSTACK','fictional-provider-transaction',12345,'ci-checkout-a');
 RAISE EXCEPTION 'Provider transaction replay across purposes accepted';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
 UPDATE cloud_core.horama_merchant_sandbox_intents SET amount_kobo=99999;
 RAISE EXCEPTION 'Intent amount mutated';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
 DELETE FROM cloud_core.horama_merchant_sandbox_receipts;
 RAISE EXCEPTION 'Receipt deletion accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$ DECLARE n int; BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_merchant_sandbox_intents) OR EXISTS(SELECT 1 FROM cloud_core.horama_merchant_sandbox_receipts)
 THEN RAISE EXCEPTION 'B sees A test payment history'; END IF;
 UPDATE cloud_core.horama_merchant_sandbox_intents SET status='REVIEW' WHERE id='20000000-0000-4000-8000-000000000001';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Cross-tenant mutation'; END IF;
 BEGIN
 INSERT INTO cloud_core.horama_merchant_sandbox_receipts(hospital_id,intent_id,provider,transaction_id,amount_kobo,verified_by)
 VALUES ('10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002','PAYSTACK','tamper',12345,'ci-checkout-a');
 RAISE EXCEPTION 'Cross-tenant receipt insert accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DELETE FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK';
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_core.horama_merchant_sandbox_receipts WHERE transaction_id='fictional-provider-transaction')
 THEN RAISE EXCEPTION 'Disconnect deleted audit receipt'; END IF;
END $$;
SET LOCAL zakatech.hospital_id = '';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_merchant_sandbox_intents) OR EXISTS(SELECT 1 FROM cloud_core.horama_merchant_sandbox_receipts)
 THEN RAISE EXCEPTION 'No context sees test payments'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS sandbox checkout receipt isolation and replay constraints';
