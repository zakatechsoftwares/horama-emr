\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_ward_moves WHERE completed_at IS NOT NULL AND target_bed IS NOT NULL AND completed_by IS NOT NULL)<>2 THEN RAISE EXCEPTION 'completed move count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.admissions WHERE status='DISCHARGED' AND "dischargeDate" IS NOT NULL AND "dischargeSummary" IS NOT NULL AND cloud_checked_out_by IS NOT NULL AND cloud_discharge_requested_by IS NOT NULL)<>1 THEN RAISE EXCEPTION 'discharge count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.admissions a JOIN cloud_emr.beds b ON b.hospital_id=a.hospital_id AND b.id=a."bedId" WHERE a.status='ACTIVE' AND (b.status<>'OCCUPIED' OR b."wardId"<>a."wardId")) THEN RAISE EXCEPTION 'occupancy mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='WARD_MOVE_REQUESTED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='WARD_MOVE_COMPLETED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='DISCHARGE_REQUESTED')<>1 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='DISCHARGE_COMPLETED')<>1 THEN RAISE EXCEPTION 'lifecycle audit mismatch'; END IF;
END $$;
\echo [cloud-inpatient-lifecycle] PASS two transfers, one discharge, reconciled occupancy and six audit events
