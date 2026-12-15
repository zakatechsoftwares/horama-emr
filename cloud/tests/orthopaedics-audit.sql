\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.fracture_records WHERE cloud_request_id IS NOT NULL)<>3 OR (SELECT count(*) FROM cloud_emr.ortho_assessments WHERE cloud_request_id IS NOT NULL)<>1 THEN RAISE EXCEPTION 'native ortho count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.fracture_records f JOIN cloud_emr.encounters e ON e.hospital_id=f.hospital_id AND e.id=f."encounterId" WHERE f.cloud_request_id IS NOT NULL AND (f."patientId"<>e."patientId" OR f."recordedById"<>e."doctorId")) THEN RAISE EXCEPTION 'fracture source mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='FRACTURE_CHARTED')<>3 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='ORTHO_ASSESSMENT_RECORDED')<>1 THEN RAISE EXCEPTION 'ortho audit mismatch'; END IF;
END $$;
\echo [cloud-ortho] PASS immutable native documentation and audit linkage
