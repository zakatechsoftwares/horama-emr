\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.admissions a JOIN cloud_emr.beds b ON b.hospital_id=a.hospital_id AND b.id=a."bedId" AND b."wardId"=a."wardId" JOIN cloud_emr.encounters e ON e.hospital_id=a.hospital_id AND e.id=a."encounterId" AND e."patientId"=a."patientId" JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE a.status='ACTIVE' AND b.status='OCCUPIED' AND e.status='LOCKED' AND v.status='COMPLETED' AND a.cloud_allocated_by IS NOT NULL)<>3 THEN RAISE EXCEPTION 'admission handoff mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.inpatient_vitals)<>3 THEN RAISE EXCEPTION 'observation count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='ADMISSION_REQUESTED')<>3 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='ADMISSION_BED_ALLOCATED')<>3 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='INPATIENT_VITALS_RECORDED')<>3 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.admissions a JOIN cloud_emr.invoices i ON i.hospital_id=a.hospital_id AND i."encounterId"=a."encounterId") THEN RAISE EXCEPTION 'unexpected admission charge'; END IF;
END $$;
\echo [cloud-inpatient] PASS three active admissions, three occupied beds, three observations and nine audit events
