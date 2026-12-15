\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_theatre_consent_review)<>1 THEN RAISE EXCEPTION 'review count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.theater_cases WHERE status='CANCELLED' AND "signInConfirmedAt" IS NOT NULL AND "timeOutConfirmedAt" IS NULL AND "operationNoteId" IS NULL)<>1 THEN RAISE EXCEPTION 'native sign-in/abort mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_consent_review r JOIN cloud_emr.theater_cases c ON c.hospital_id=r.hospital_id AND c.id=r.case_id JOIN cloud_emr.anaesthesia_records a ON a.hospital_id=c.hospital_id AND a."theaterCaseId"=c.id WHERE c."surgeonId"=r.reviewer_id OR a."anaesthesiaStartTime" IS NOT NULL OR a."inductionTime" IS NOT NULL OR EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_slots s WHERE s.hospital_id=c.hospital_id AND s.case_id=c.id) OR EXISTS(SELECT 1 FROM cloud_core.theatre_admission_holds h WHERE h.hospital_id=c.hospital_id AND h.case_id=c.id)) THEN RAISE EXCEPTION 'review separation or abort reconciliation'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_consent_events e JOIN cloud_emr.cloud_theatre_consent_review r ON r.hospital_id=e.hospital_id AND r.consent_id=e.consent_id WHERE e.decision='WITHDRAWN' AND e.actor_id='clinical-95')<>1 THEN RAISE EXCEPTION 'team withdrawal missing'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('THEATRE_CONSENT_REVIEWED','THEATRE_NATIVE_SIGN_IN','THEATRE_CONSENT_WITHDRAWAL_REPORTED','THEATRE_PREINDUCTION_ABORT'))<>4 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-native-signin] PASS native sign-in and preinduction abort reconciliation
