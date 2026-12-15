\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.vital_signs)<>2 THEN RAISE EXCEPTION 'vitals count mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.encounters e JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" AND v."patientId"=e."patientId" JOIN cloud_emr.vital_signs s ON s.hospital_id=v.hospital_id AND s."visitId"=v.id WHERE e.status='DRAFT' AND v.status='WITH_DOCTOR' AND e."doctorId"=v."doctorId" AND s."recordedById"=v."nurseId" AND e."historyOfPresentingComplaint" IS NOT NULL)<>2 THEN RAISE EXCEPTION 'clinical linkage mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='TRIAGE_RECORDED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='CONSULTATION_STARTED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='CONSULTATION_DRAFT_SAVED')<>2 THEN RAISE EXCEPTION 'clinical audit mismatch'; END IF;
END $$;
\echo [cloud-workflow] PASS two clinical workflows and six audit entries
