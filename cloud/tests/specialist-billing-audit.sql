\set ON_ERROR_STOP on
DROP FUNCTION cloud_emr.ci_specialist_implant();
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_specialist_sources)<>2 OR (SELECT count(*) FROM cloud_emr.invoices WHERE cloud_specialist_source_id IS NOT NULL AND status='PAID')<>2 THEN RAISE EXCEPTION 'specialist source/invoice count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_specialist_bills b JOIN cloud_emr.invoices i ON i.hospital_id=b.hospital_id AND i.id=b.invoice_id JOIN cloud_emr.insurance_claims c ON c.hospital_id=i.hospital_id AND c."invoiceId"=i.id WHERE i.status='PAID' AND i."paidAmount"=500 AND i."balanceDue"=0 AND c.status='PAID' AND c."amountReceived"=400)<>1 THEN RAISE EXCEPTION 'specialist insurance reconciliation';END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE cloud_specialist_source_id IS NOT NULL AND (SELECT coalesce(sum(p.amount),0) FROM cloud_emr.payments p WHERE p.hospital_id=i.hospital_id AND p."invoiceId"=i.id)<>i."paidAmount") THEN RAISE EXCEPTION 'specialist payment ledger mismatch';END IF;
END $$;
