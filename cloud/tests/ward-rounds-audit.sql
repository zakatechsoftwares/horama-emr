\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.encounters e JOIN cloud_emr.admissions a ON a.hospital_id=e.hospital_id AND a.id=e."admissionId" AND a."patientId"=e."patientId" WHERE e.cloud_round_request_id IS NOT NULL AND e.type='INPATIENT' AND e.status='LOCKED' AND e."doctorId"=a."admittedById" AND e."lockedAt" IS NOT NULL)<>3 THEN RAISE EXCEPTION 'round linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.inpatient_vitals WHERE cloud_fluid_request_id IS NOT NULL)<>3 THEN RAISE EXCEPTION 'fluid count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.inpatient_vitals WHERE cloud_fluid_request_id IS NOT NULL AND "urineOutput" IS NULL)<>1 THEN RAISE EXCEPTION 'unknown observation lost'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.inpatient_vitals a JOIN cloud_emr.inpatient_vitals b ON a.hospital_id=b.hospital_id AND a."admissionId"=b."admissionId" AND a.id<b.id AND a.cloud_fluid_start<b.cloud_fluid_end AND a.cloud_fluid_end>b.cloud_fluid_start) THEN RAISE EXCEPTION 'overlapping intervals'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='INPATIENT_ROUND_RECORDED')<>3 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='INPATIENT_FLUID_RECORDED')<>3 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-ward-rounds] PASS three locked rounds, three fluid intervals and six audit events
