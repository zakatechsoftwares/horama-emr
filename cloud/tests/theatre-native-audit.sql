\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.theater_cases WHERE cloud_cancelled_at IS NOT NULL AND status='CANCELLED' AND cloud_cancelled_by="surgeonId")<>1 THEN RAISE EXCEPTION 'cancellation count'; END IF;
 IF (SELECT count(*) FROM cloud_core.theatre_admission_holds)<>1 OR EXISTS(SELECT 1 FROM cloud_core.theatre_admission_holds h JOIN cloud_emr.theater_cases c ON c.hospital_id=h.hospital_id AND c.id=h.case_id WHERE c.status<>'SCHEDULED') THEN RAISE EXCEPTION 'hold mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_slots s JOIN cloud_emr.theater_cases c ON c.hospital_id=s.hospital_id AND c.id=s.case_id WHERE c.status='CANCELLED') THEN RAISE EXCEPTION 'cancelled slot retained'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anaesthesia_observations o JOIN cloud_emr.anaesthesia_records a ON a.hospital_id=o.hospital_id AND a.id=o."anaesthesiaRecordId" WHERE o.cloud_observation_phase='PREOP' AND a.status='PREOP' AND a."anaesthesiaStartTime" IS NULL AND o."pulseBpm"=80)<>1 THEN RAISE EXCEPTION 'native observation mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_CASE_CANCELLED')<>1 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_PREOP_OBSERVATION')<>1 THEN RAISE EXCEPTION 'native audit mismatch'; END IF;
END $$;
\echo [cloud-theatre-native] PASS cancellation, one remaining admission hold, native preop observation and audit
