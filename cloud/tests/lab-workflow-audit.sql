\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.investigations WHERE status='COMPLETED' AND "reviewedByScientist" AND cloud_verified_at IS NOT NULL AND cloud_verified_by<>"techId" AND "specimenCollectedAt" IS NOT NULL AND "resultedAt" IS NOT NULL AND "labResultNo" IS NOT NULL)<>2 THEN RAISE EXCEPTION 'verified result linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.investigations WHERE status='COMPLETED' AND "hasCriticalResult")<>1 THEN RAISE EXCEPTION 'critical flag mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='LAB_SPECIMEN_COLLECTED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='LAB_RESULT_ENTERED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='LAB_RESULT_VERIFIED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='LAB_RESULT_READ')<>2 THEN RAISE EXCEPTION 'lab audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.investigations i WHERE i.status='COMPLETED' AND NOT EXISTS(SELECT 1 FROM cloud_emr.invoice_lines l JOIN cloud_emr.invoices v ON v.hospital_id=l.hospital_id AND v.id=l."invoiceId" WHERE l.hospital_id=i.hospital_id AND l.cloud_investigation_id=i.id AND v.status='PAID' AND v."encounterId"=i."encounterId")) THEN RAISE EXCEPTION 'unpaid investigation verified'; END IF;
END $$;
\echo [cloud-lab] PASS two verified reports, independent verification, paid linkage and eight audit events
