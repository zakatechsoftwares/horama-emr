-- Restricted runtime: durable reference uniqueness, append-only and tenant scope.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL zakatech.hospital_id='10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-collect-a','CICOLLA','ci-collect-a@example.test','DISABLED','Test','Cashier','CASHIER',now()),
 ('ci-limit-a','CILIMITA','ci-limit-a@example.test','DISABLED','Test','Admin','ADMIN',now());
INSERT INTO cloud_core.horama_collection_references(reference,target_kind,target_id,amount,method,actor_id)
 VALUES ('REF-100','INVOICE','fictional-invoice',100,'BANK_TRANSFER','ci-collect-a');
INSERT INTO cloud_core.horama_merchant_reconfirm_limits(actor_id) VALUES('ci-limit-a');
DO $$ BEGIN
 BEGIN
  INSERT INTO cloud_core.horama_collection_references(reference,target_kind,target_id,amount,method,actor_id)
   VALUES ('REF-100','WALLET','fictional-wallet',100,'POS','ci-collect-a');
  RAISE EXCEPTION 'Cross-ledger reference reuse allowed';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  UPDATE cloud_core.horama_collection_references SET amount=1;
  RAISE EXCEPTION 'Historical collection reference mutated';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  DELETE FROM cloud_core.horama_collection_references;
  RAISE EXCEPTION 'Historical collection reference removed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE cloud_core.horama_merchant_reconfirm_limits SET attempts=11;
  RAISE EXCEPTION 'Invalid durable count';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE cloud_core.horama_merchant_reconfirm_limits SET attempts=10 WHERE actor_id='ci-limit-a';
END $$;
SET LOCAL zakatech.hospital_id='10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_collection_references) OR EXISTS(SELECT 1 FROM cloud_core.horama_merchant_reconfirm_limits)
 THEN RAISE EXCEPTION 'Cross-tenant payment security data read'; END IF;
 BEGIN
  INSERT INTO cloud_core.horama_collection_references(hospital_id,reference,target_kind,target_id,amount,method,actor_id)
  VALUES('10000000-0000-4000-8000-000000000001','REF-101','FAMILY','fictional-family',100,'POS','ci-collect-a');
  RAISE EXCEPTION 'Cross-tenant reference insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-collect-b','CICOLLB','ci-collect-b@example.test','DISABLED','Test','Cashier','CASHIER',now());
INSERT INTO cloud_core.horama_collection_references(reference,target_kind,target_id,amount,method,actor_id)
 VALUES ('REF-100','FAMILY','fictional-family-b',100,'BANK_TRANSFER','ci-collect-b');
SET LOCAL zakatech.hospital_id='';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_collection_references) OR EXISTS(SELECT 1 FROM cloud_core.horama_merchant_reconfirm_limits)
 THEN RAISE EXCEPTION 'No-context payment security read'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS collection reference uniqueness, tenant isolation and durable confirmation permissions';
