\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.procedure_consents WHERE cloud_case_id IS NOT NULL AND NOT "consentGiven" AND "captureMethod"='UNSIGNED')<>2 THEN RAISE EXCEPTION 'draft count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_consent_events)<>3 OR (SELECT count(*) FROM cloud_emr.cloud_consent_events WHERE decision='WITHDRAWN')<>1 OR (SELECT count(*) FROM cloud_emr.cloud_consent_events WHERE decision='DECLINED')<>1 THEN RAISE EXCEPTION 'consent event count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.procedure_consents p JOIN cloud_emr.theater_cases c ON c.hospital_id=p.hospital_id AND c.id=p.cloud_case_id WHERE (p."patientId",p."admissionId",p."encounterId") IS DISTINCT FROM (c."patientId",c."admissionId",c."encounterId")) THEN RAISE EXCEPTION 'wrong patient linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_CONSENT_DRAFT')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='THEATRE_CONSENT_DECISION')<>3 THEN RAISE EXCEPTION 'consent audit count'; END IF;
END $$;
\echo [cloud-consent] PASS two case-linked unsigned drafts, three immutable decisions, five audit events
