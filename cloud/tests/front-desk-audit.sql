\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.patients WHERE "hospitalNumber" LIKE 'ZC-%')<>8 THEN RAISE EXCEPTION 'unexpected automatic registrations'; END IF;
 IF (SELECT count(*) FROM cloud_emr.patients WHERE "hospitalNumber" LIKE 'ZC-%' AND dob='2000-02-29' AND gender='FEMALE' AND phone='00000000000' AND "nextOfKinRelationship"='Sibling')<>8 THEN RAISE EXCEPTION 'demographic persistence mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.visits WHERE registration_service_id IN ('free-a','free-b') AND status='WAITING_TRIAGE')<>8 THEN RAISE EXCEPTION 'unexpected free check-ins'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='PATIENT_CHECKED_IN')<>8 THEN RAISE EXCEPTION 'missing visit audit'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.visits v LEFT JOIN cloud_emr.audit_logs a ON a.hospital_id=v.hospital_id AND a."entityId"=v.id AND a."userId"=v."checkedInById" AND a.action='PATIENT_CHECKED_IN' WHERE v.registration_service_id IS NOT NULL AND a.id IS NULL) THEN RAISE EXCEPTION 'wrong audit linkage'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoices) THEN RAISE EXCEPTION 'free check-in created invoice'; END IF;
END $$;
\echo [cloud-front-desk] PASS persisted demographics, eight tenant-qualified check-ins and matching audit, no invoices or payment writes
