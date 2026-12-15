\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_ip_sources)<>3 OR (SELECT count(*) FROM cloud_emr.cloud_hmo_ip_bills)<>3 THEN RAISE EXCEPTION 'inpatient source count';END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_ip_bills b JOIN cloud_emr.invoices i ON i.hospital_id=b.hospital_id AND i.id=b.invoice_id JOIN cloud_emr.insurance_claims c ON c.hospital_id=i.hospital_id AND c."invoiceId"=i.id WHERE i.status='PAID' AND c.status='PAID' AND i."paidAmount"=b.gross AND i."balanceDue"=0 AND c."amountReceived"=b.covered AND (SELECT sum(amount) FROM cloud_emr.payments p WHERE p.hospital_id=i.hospital_id AND p."invoiceId"=i.id)=b.gross)<>3 THEN RAISE EXCEPTION 'inpatient ledger mismatch';END IF;
END $$;
\echo [cloud-hmo-ip] PASS three source-linked insurance invoices
