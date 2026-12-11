\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_enrolments)<>2 OR (SELECT count(*) FROM cloud_emr.cloud_hmo_eligibility_events)<>2 OR (SELECT count(*) FROM cloud_emr.hmo_authorizations WHERE cloud_enrolment_id IS NOT NULL AND status='REVOKED')<>1 OR (SELECT count(*) FROM cloud_emr.cloud_hmo_auth_events)<>2 THEN RAISE EXCEPTION 'HMO record count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_enrolments e JOIN cloud_emr.patients p ON p.hospital_id=e.hospital_id AND p.id=e.patient_id WHERE p."paymentType"<>'OUT_OF_POCKET') THEN RAISE EXCEPTION 'Unintended clinical billing mutation'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('HMO_ENROLMENT_RECORDED','HMO_ELIGIBILITY_ATTESTED','HMO_AUTH_REQUESTED','HMO_AUTH_DECISION_ATTESTED'))<>7 THEN RAISE EXCEPTION 'HMO audit count'; END IF;
END $$;
\echo [cloud-hmo-eligibility] PASS linkage, audit, unchanged clinical billing type
