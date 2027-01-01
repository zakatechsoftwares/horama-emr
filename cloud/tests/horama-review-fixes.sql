-- Review C1 and C4 (migration 155). Run as restricted zak_horama_api member; fixtures rolled back.
\set ON_ERROR_STOP 1
BEGIN;
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000001';
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES
 ('ci-review-admin','CIRA','ci-review-admin@example.test','DISABLED-NOT-A-PASSWORD-HASH','Ada','Fictional','ADMIN',now()),
 ('ci-review-nurse','CIRN','ci-review-nurse@example.test','DISABLED-NOT-A-PASSWORD-HASH','Ngozi','Fictional','NURSE',now());
INSERT INTO cloud_emr.users(id,"staffId",email,"passwordHash","firstName","lastName",role,"isActive","updatedAt") VALUES
 ('ci-review-gone','CIRG','ci-review-gone@example.test','DISABLED-NOT-A-PASSWORD-HASH','Gbenga','Fictional','ADMIN',false,now());
INSERT INTO cloud_emr.patients(id,"hospitalNumber","firstName","lastName",gender,dob,"registeredById","updatedAt")
 VALUES ('ci-review-patient','CIRP-1','Fictional','Patient','FEMALE','1990-01-01','ci-review-admin',now());
-- C1: a mark is stored for this hospital only, and is read back only here.
INSERT INTO cloud_core.horama_paystack_test_patients(patient_id,marked_by) VALUES('ci-review-patient','ci-review-admin');
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_core.horama_paystack_test_patients WHERE patient_id='ci-review-patient')<>1 THEN RAISE EXCEPTION 'C1 mark missing'; END IF;
END $$;
-- C4: only an active administrator of this hospital may enrol a first authenticator.
DO $$ BEGIN
 IF cloud_core.enroll_first_merchant_factor('ci-review-nurse',repeat('a',64),'v2.fictional') THEN RAISE EXCEPTION 'C4: nurse enrolled'; END IF;
 IF cloud_core.enroll_first_merchant_factor('ci-review-gone',repeat('b',64),'v2.fictional') THEN RAISE EXCEPTION 'C4: inactive admin enrolled'; END IF;
 IF cloud_core.enroll_first_merchant_factor('no-such-user',repeat('c',64),'v2.fictional') THEN RAISE EXCEPTION 'C4: unknown actor enrolled'; END IF;
 IF NOT cloud_core.enroll_first_merchant_factor('ci-review-admin',repeat('d',64),'v2.fictional') THEN RAISE EXCEPTION 'C4: active admin refused'; END IF;
END $$;
SET LOCAL zakatech.hospital_id = '10000000-0000-4000-8000-000000000002';
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM cloud_core.horama_paystack_test_patients) THEN RAISE EXCEPTION 'C1: hospital B sees A marks'; END IF;
 BEGIN
  INSERT INTO cloud_core.horama_paystack_test_patients(hospital_id,patient_id,marked_by)
   VALUES('10000000-0000-4000-8000-000000000001','ci-review-patient','ci-review-admin');
  RAISE EXCEPTION 'C1: cross-hospital mark succeeded';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- The admin of hospital A is not an admin of hospital B.
 IF cloud_core.enroll_first_merchant_factor('ci-review-admin',repeat('e',64),'v2.fictional') THEN RAISE EXCEPTION 'C4: cross-hospital enrol'; END IF;
END $$;
SELECT 'PASS C1 test-patient marks are per hospital; C4 first enrolment needs an active administrator' AS result;
ROLLBACK;
