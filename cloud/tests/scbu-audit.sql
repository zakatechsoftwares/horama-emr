\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.admissions WHERE cloud_neonatal_outcome_id IS NOT NULL AND status='ACTIVE')<>2 THEN RAISE EXCEPTION 'neonatal admissions'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.admissions a JOIN cloud_emr.labour_delivery_outcome o ON o.hospital_id=a.hospital_id AND o.id=a.cloud_neonatal_outcome_id JOIN cloud_emr.labour_records r ON r.hospital_id=o.hospital_id AND r.id=o."labourRecordId" WHERE a.id=r."admissionId" OR a."patientId"<>o."babyPatientId") THEN RAISE EXCEPTION 'mother/baby mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.neonatal_observations WHERE cloud_request_id IS NOT NULL)<>2 THEN RAISE EXCEPTION 'native observation count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('NEONATAL_ADMISSION_REQUESTED','NEONATAL_COT_ALLOCATED','NEONATAL_OBSERVATION_RECORDED'))<>6 THEN RAISE EXCEPTION 'audit count'; END IF;
END $$;
\echo [cloud-scbu] PASS separate admission and observation audit
