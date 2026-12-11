\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.encounters e JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE e.status='LOCKED' AND e.cloud_completion_note IS NOT NULL AND e."lockedAt" IS NOT NULL AND v.status='COMPLETED' AND v."checkedOutAt" IS NOT NULL)<>3 THEN RAISE EXCEPTION 'completion linkage mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.encounters WHERE status='LOCKED' AND cloud_lab_reviewed_at IS NOT NULL AND cloud_lab_review_note IS NOT NULL)<>2 THEN RAISE EXCEPTION 'review linkage mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.appointments a JOIN cloud_emr.encounters e ON e.hospital_id=a.hospital_id AND e.id=a.cloud_source_encounter_id AND e."patientId"=a."patientId" AND e."doctorId"=a."doctorId" WHERE a.status='PENDING' AND e.status='LOCKED')<>1 THEN RAISE EXCEPTION 'appointment linkage mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='LAB_RESULTS_ACKNOWLEDGED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='OUTPATIENT_COMPLETED')<>3 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='FOLLOWUP_REQUESTED')<>1 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-close] PASS three completed visits, two result reviews, one pending followup and six matching audit events
