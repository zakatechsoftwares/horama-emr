-- Run as restricted zak_horama_api member; disposable fixtures rolled back.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-merchant-a','CIMA','ci-merchant-a@example.test','DISABLED-NOT-A-PASSWORD-HASH','Ada','Fictional','ADMIN',now());
INSERT INTO cloud_core.horama_merchant_connections(provider,encrypted_credential,updated_by)
 VALUES ('PAYSTACK','v1.fictional-encrypted-a','ci-merchant-a');
INSERT INTO cloud_core.horama_merchant_connections(provider,encrypted_credential,updated_by)
 VALUES ('MONNIFY','v1.fictional-monnify-a','ci-merchant-a');
INSERT INTO cloud_core.horama_merchant_connection_events(provider,action,actor_id)
 VALUES ('PAYSTACK','SANDBOX_VERIFIED','ci-merchant-a');
INSERT INTO cloud_core.horama_merchant_connection_events(provider,action,actor_id)
 VALUES ('MONNIFY','SANDBOX_VERIFIED','ci-merchant-a');
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$
DECLARE n int;
BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_merchant_connections) OR EXISTS(SELECT 1 FROM cloud_core.horama_merchant_connection_events)
 THEN RAISE EXCEPTION 'Hospital B sees A credentials or events'; END IF;
 UPDATE cloud_core.horama_merchant_connections SET encrypted_credential='v1.tamper' WHERE provider='PAYSTACK';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Cross-tenant update'; END IF;
 DELETE FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>0 THEN RAISE EXCEPTION 'Cross-tenant deletion'; END IF;
 BEGIN
  INSERT INTO cloud_core.horama_merchant_connections(hospital_id,provider,encrypted_credential,updated_by)
  VALUES('10000000-0000-4000-8000-000000000001','FLUTTERWAVE','v1.tamper','ci-merchant-a');
  RAISE EXCEPTION 'Cross-tenant insert succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-merchant-b','CIMB','ci-merchant-b@example.test','DISABLED-NOT-A-PASSWORD-HASH','Bisi','Fictional','ADMIN',now());
INSERT INTO cloud_core.horama_merchant_connections(provider,encrypted_credential,updated_by)
 VALUES ('PAYSTACK','v1.fictional-encrypted-b','ci-merchant-b');
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
DO $$
BEGIN
 IF (SELECT encrypted_credential FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK') IS DISTINCT FROM 'v1.fictional-encrypted-a'
 THEN RAISE EXCEPTION 'Hospital A credential mixed or overwritten'; END IF;
 BEGIN
  DELETE FROM cloud_core.horama_merchant_connection_events;
  RAISE EXCEPTION 'Audit event deletion succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 DELETE FROM cloud_core.horama_merchant_connections WHERE provider='PAYSTACK';
 IF NOT EXISTS(SELECT 1 FROM cloud_core.horama_merchant_connection_events) THEN RAISE EXCEPTION 'Disconnect lost history'; END IF;
END $$;
SET LOCAL zakatech.hospital_id = '';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_merchant_connections) OR EXISTS(SELECT 1 FROM cloud_core.horama_merchant_connection_events)
 THEN RAISE EXCEPTION 'No context sees credentials'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS sandbox merchant tenant isolation';

