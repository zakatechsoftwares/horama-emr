\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.invoices WHERE notes='CLOUD_CONSULTATION' AND status='PAID' AND "balanceDue"=0)<>2 THEN RAISE EXCEPTION 'consultation invoice count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoice_lines l JOIN cloud_emr.invoices i ON i.hospital_id=l.hospital_id AND i.id=l."invoiceId" WHERE i.notes='CLOUD_CONSULTATION')<>5 THEN RAISE EXCEPTION 'invoice line count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE notes='CLOUD_CONSULTATION' AND i."totalAmount"<>(SELECT sum(l."totalPrice") FROM cloud_emr.invoice_lines l WHERE l.hospital_id=i.hospital_id AND l."invoiceId"=i.id)) THEN RAISE EXCEPTION 'invoice total mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.payments WHERE reference LIKE 'ZC-CONSULT:%')<>2 THEN RAISE EXCEPTION 'payment count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices i JOIN cloud_emr.encounters e ON e.hospital_id=i.hospital_id AND e.id=i."encounterId" AND e."patientId"=i."patientId" JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE i.notes='CLOUD_CONSULTATION' AND e.status='SUBMITTED' AND v.status IN ('WAITING_RESULTS','WAITING_PHARMACY'))<>2 THEN RAISE EXCEPTION 'queue linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='CONSULTATION_SUBMITTED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='CONSULTATION_PAYMENT_RECORDED')<>2 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE urgency='URGENT' AND "encounterId" IN (SELECT "encounterId" FROM cloud_emr.invoices WHERE notes='CLOUD_CONSULTATION')) THEN RAISE EXCEPTION 'urgent order billed'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.dispenses) THEN RAISE EXCEPTION 'unexpected dispensing'; END IF;
END $$;
\echo [cloud-consult-billing] PASS two paid consultation invoices, five priced lines, two receipts, distinct queues, audit and no dispensing
