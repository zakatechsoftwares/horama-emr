\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.anaesthesia_observations WHERE cloud_observation_phase='INTRAOP')<>2 THEN RAISE EXCEPTION 'observation count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anaesthesia_events WHERE cloud_request_id IS NOT NULL)<>2 THEN RAISE EXCEPTION 'event count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_observations o JOIN cloud_emr.anaesthesia_records a ON a.hospital_id=o.hospital_id AND a.id=o."anaesthesiaRecordId" WHERE o.cloud_observation_phase='INTRAOP' AND (o."recordedById"<>a."anaesthetistId" OR o."observationTime"<a."anaesthesiaStartTime")) THEN RAISE EXCEPTION 'observation linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_INTRAOP_OBSERVATION')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_ANAESTHETIC_EVENT')<>2 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-native-anaesthetic-log] PASS native observations and events audit
