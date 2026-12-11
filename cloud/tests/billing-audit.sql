\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.invoices WHERE notes='CLOUD_REGISTRATION')<>3 THEN RAISE EXCEPTION 'registration invoice count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoice_lines)<>3 OR (SELECT count(*) FROM cloud_emr.payments)<>2 THEN RAISE EXCEPTION 'line/payment count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices i JOIN cloud_emr.visits v ON v.hospital_id=i.hospital_id AND v.id=i."visitId" WHERE i.notes='CLOUD_REGISTRATION' AND i.status='PAID' AND i."balanceDue"=0 AND i."paidAmount"=i."totalAmount" AND v.status='WAITING_TRIAGE')<>2 THEN RAISE EXCEPTION 'paid queue advancement mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices i JOIN cloud_emr.visits v ON v.hospital_id=i.hospital_id AND v.id=i."visitId" WHERE i.notes='CLOUD_REGISTRATION' AND i.status='ISSUED' AND i."balanceDue"=i."totalAmount" AND v.status='WAITING_PAYMENT')<>1 THEN RAISE EXCEPTION 'unpaid queue mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='REGISTRATION_INVOICE_ISSUED')<>3 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='REGISTRATION_PAYMENT_RECORDED')<>2 THEN RAISE EXCEPTION 'missing audit'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.payments p LEFT JOIN cloud_emr.audit_logs a ON a.hospital_id=p.hospital_id AND a."entityId"=p.id AND a."userId"=p."processedById" AND a.action='REGISTRATION_PAYMENT_RECORDED' WHERE a.id IS NULL) THEN RAISE EXCEPTION 'payment audit actor mismatch'; END IF;
END $$;
\echo [cloud-billing] PASS persisted totals, 3 invoices/lines, 2 cash payments, 1 unpaid visit and matching audits
