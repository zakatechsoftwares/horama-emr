\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_theatre_rehearsal)<>9 OR (SELECT count(DISTINCT stage) FROM cloud_emr.cloud_theatre_rehearsal)<>9 THEN RAISE EXCEPTION 'rehearsal stage count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_rehearsal r JOIN cloud_emr.theater_cases c ON c.hospital_id=r.hospital_id AND c.id=r.case_id WHERE c.status NOT IN ('SCHEDULED','CANCELLED') OR c."signInConfirmedAt" IS NOT NULL OR c."timeOutConfirmedAt" IS NOT NULL OR c."signOutConfirmedAt" IS NOT NULL OR c."operationNoteId" IS NOT NULL) THEN RAISE EXCEPTION 'rehearsal mutated actual case'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_rehearsal WHERE stage='QUOTE' AND (payload->>'invoiceCreated'<>'false' OR payload->>'paymentRecorded'<>'false' OR payload->>'amount'<>'1000.00')) THEN RAISE EXCEPTION 'quote invariant'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_REHEARSAL_RECORDED')<>9 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-theatre-rehearsal] PASS ordered documentation only, quote only, no actual operative transitions
