\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_theatre_outcomes)<>2 OR (SELECT count(*) FROM cloud_emr.operation_notes WHERE cloud_case_id IS NOT NULL)<>1 THEN RAISE EXCEPTION 'operative outcome count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_theatre_outcomes o JOIN cloud_emr.theater_cases c ON c.hospital_id=o.hospital_id AND c.id=o.case_id WHERE c.status='RECOVERY' AND c."signOutConfirmedAt" IS NOT NULL)<>2 THEN RAISE EXCEPTION 'sign-out count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.operation_notes o JOIN cloud_emr.theater_cases c ON c.hospital_id=o.hospital_id AND c.id=o.cloud_case_id WHERE c."operationNoteId" IS DISTINCT FROM o.id OR (o."patientId",o."admissionId",o."encounterId") IS DISTINCT FROM (c."patientId",c."admissionId",c."encounterId")) THEN RAISE EXCEPTION 'native note association'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_theatre_outcomes o JOIN cloud_core.theatre_admission_holds h ON h.hospital_id=o.hospital_id AND h.case_id=o.case_id)<>2 THEN RAISE EXCEPTION 'premature hold release'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_NATIVE_OUTCOME')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_NATIVE_SIGN_OUT')<>2 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-native-operation] PASS operative note and sign-out linkage, holds retained and audit
