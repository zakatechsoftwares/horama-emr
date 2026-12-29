-- Restricted runtime role; disposable fixtures, no provider or email requests.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL zakatech.hospital_id='10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt")
 VALUES ('ci-external-a','CIEXA','ci-external-a@example.test','DISABLED','Ada','Fictional','PROPRIETOR',now());
INSERT INTO cloud_emr.expenses(id,amount,category,description,status,"recordedById","approvedById","updatedAt")
 VALUES ('ci-exp-a',123.45,'SUPPLIES','Fictional expense','PAID','ci-external-a','ci-external-a',now()),
 ('ci-exp-b',123.45,'SUPPLIES','Fictional second expense','PAID','ci-external-a','ci-external-a',now());
INSERT INTO cloud_core.horama_external_payment_challenges(actor_id,payload_hash,otp_hash)
 VALUES('ci-external-a',repeat('a',64),'fictional-hash');
INSERT INTO cloud_core.horama_external_payments(actor_id,expense_id,amount,method,reference)
 VALUES('ci-external-a','ci-exp-a',123.45,'CASH','REC-123');
DO $$ BEGIN
 BEGIN
  INSERT INTO cloud_core.horama_external_payments(actor_id,expense_id,amount,method,reference)
  VALUES('ci-external-a','ci-exp-b',123.45,'CASH','REC-123');
  RAISE EXCEPTION 'Duplicate reference allowed';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  INSERT INTO cloud_core.horama_external_payments(actor_id,expense_id,amount,method,reference)
  VALUES('ci-external-a','ci-exp-a',123.45,'CASH','REC-456');
  RAISE EXCEPTION 'Duplicate target allowed';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  UPDATE cloud_core.horama_external_payments SET reference='TAMPER';
  RAISE EXCEPTION 'Audit update allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  DELETE FROM cloud_core.horama_external_payments;
  RAISE EXCEPTION 'Audit deletion allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  UPDATE cloud_core.horama_external_payment_challenges SET payload_hash=repeat('b',64);
  RAISE EXCEPTION 'Challenge mutation allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE cloud_core.horama_external_payment_challenges SET attempts=1;
END $$;
SET LOCAL zakatech.hospital_id='10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_external_payments) OR EXISTS(SELECT 1 FROM cloud_core.horama_external_payment_challenges)
 THEN RAISE EXCEPTION 'Cross-tenant read'; END IF;
 BEGIN
  INSERT INTO cloud_core.horama_external_payments(hospital_id,actor_id,expense_id,amount,method,reference)
  VALUES('10000000-0000-4000-8000-000000000001','ci-external-a','ci-exp-b',123.45,'CASH','REC-456');
  RAISE EXCEPTION 'Cross-tenant insert allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO cloud_core.horama_external_payments(actor_id,expense_id,amount,method,reference)
  VALUES('ci-external-a','ci-exp-b',123.45,'CASH','REC-456');
  RAISE EXCEPTION 'Cross-tenant foreign keys allowed';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
END $$;
SET LOCAL zakatech.hospital_id='';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_external_payments) OR EXISTS(SELECT 1 FROM cloud_core.horama_external_payment_challenges)
 THEN RAISE EXCEPTION 'No-context read'; END IF;
END $$;
ROLLBACK;
SELECT 'PASS external payment tenant isolation and append-only receipts';
