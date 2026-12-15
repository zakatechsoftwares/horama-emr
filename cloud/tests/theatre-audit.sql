\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.theater_cases WHERE cloud_booking_request IS NOT NULL AND status IN ('SCHEDULED','CANCELLED') AND cloud_planned_service_id IS NOT NULL)<>2 THEN RAISE EXCEPTION 'case count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_theatre_slots)<>5 THEN RAISE EXCEPTION 'resource slot count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_slots a JOIN cloud_emr.cloud_theatre_slots b ON a.hospital_id=b.hospital_id AND a.resource_kind=b.resource_kind AND a.resource_id=b.resource_id AND a.case_id<b.case_id AND a.starts_at<b.ends_at AND a.ends_at>b.starts_at) THEN RAISE EXCEPTION 'resource overlap'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anaesthesia_records WHERE status='PREOP' AND cloud_preop_assessed_at IS NOT NULL AND "anaesthesiaStartTime" IS NULL AND "inductionTime" IS NULL)<>1 THEN RAISE EXCEPTION 'preop record mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_CASE_BOOKED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_PREOP_RECORDED')<>1 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-theatre] PASS two cases, five remaining room/team slots, one preop assessment and three audit events
