\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.labour_records WHERE status='DELIVERED' AND cloud_fetus_count IS NOT NULL)<>2 THEN RAISE EXCEPTION 'labour count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.labour_observations WHERE cloud_request_id IS NOT NULL)<>3 OR (SELECT count(*) FROM cloud_emr.labour_delivery_outcome WHERE cloud_baby_number IS NOT NULL AND "babyPatientId" IS NULL)<>3 THEN RAISE EXCEPTION 'observation or outcome count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.labour_records r JOIN cloud_emr.anc_bookings b ON b.hospital_id=r.hospital_id AND b.id=r."ancBookingId" AND b."patientId"=r."patientId" JOIN cloud_emr.admissions a ON a.hospital_id=r.hospital_id AND a.id=r."admissionId" AND a."patientId"=r."patientId" WHERE r.status='DELIVERED' AND b.status='DELIVERED' AND a.status='ACTIVE')<>2 THEN RAISE EXCEPTION 'maternity linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('LABOUR_RECORD_STARTED','LABOUR_OBSERVATION_RECORDED','LABOUR_DELIVERY_RECORDED'))<>7 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-labour] PASS two labour records, three observations, three outcomes and seven audit events
