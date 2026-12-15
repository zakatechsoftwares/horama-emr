\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.anaesthesia_records WHERE cloud_start_notes IS NOT NULL AND status='IN_PROGRESS' AND "anaesthesiaStartTime" IS NOT NULL AND "inductionTime" IS NULL AND "procedureStartTime" IS NULL)<>2 THEN RAISE EXCEPTION 'native start count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.theater_cases WHERE status='IN_PROGRESS' AND "timeOutConfirmedAt" IS NOT NULL AND "signOutConfirmedAt" IS NULL)<>1 THEN RAISE EXCEPTION 'native time-out count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_ANAESTHESIA_STARTED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_NATIVE_TIME_OUT')<>1 THEN RAISE EXCEPTION 'native start audit'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_consent_events e JOIN cloud_emr.procedure_consents p ON p.hospital_id=e.hospital_id AND p.id=e.consent_id JOIN cloud_emr.anaesthesia_records a ON a.hospital_id=p.hospital_id AND a."theaterCaseId"=p.cloud_case_id WHERE a.cloud_start_notes IS NOT NULL AND e.decision='WITHDRAWN')<>2 THEN RAISE EXCEPTION 'withdrawal missing'; END IF;
END $$;
\echo [cloud-native-anaesthesia] PASS native starts, one time-out, two withdrawals
