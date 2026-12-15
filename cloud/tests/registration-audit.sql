\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.patients WHERE "hospitalNumber" LIKE 'REG-%')<>3 THEN RAISE EXCEPTION 'unexpected registration count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='PATIENT_REGISTERED')<>3 THEN RAISE EXCEPTION 'unexpected audit count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.patients p LEFT JOIN cloud_emr.audit_logs a ON a.hospital_id=p.hospital_id AND a."entityId"=p.id AND a."userId"=p."registeredById" AND a.action='PATIENT_REGISTERED' WHERE p."hospitalNumber" LIKE 'REG-%' AND a.id IS NULL) THEN RAISE EXCEPTION 'missing actor/tenant audit linkage'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.audit_logs WHERE action='PATIENT_REGISTERED' AND (before IS NOT NULL OR after IS NOT NULL)) THEN RAISE EXCEPTION 'unexpected demographic audit payload'; END IF;
END $$;
\echo [cloud-registration] PASS three committed patient records, three matching actor/tenant audit entries, rollback preserved atomicity
