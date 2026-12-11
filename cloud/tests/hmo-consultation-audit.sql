\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_consult_services)<>2 OR (SELECT count(*) FROM cloud_emr.cloud_hmo_consult_bills)<>1 THEN RAISE EXCEPTION 'service/invoice count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_consult_bills b JOIN cloud_emr.invoices i ON i.hospital_id=b.hospital_id AND i.id=b.invoice_id JOIN cloud_emr.insurance_claims c ON c.hospital_id=i.hospital_id AND c."invoiceId"=i.id JOIN cloud_emr.encounters e ON e.hospital_id=b.hospital_id AND e.id=b.encounter_id JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE i.status='PAID' AND i."paidAmount"=500 AND i."balanceDue"=0 AND c.status='PAID' AND c."amountReceived"=400 AND e.status='LOCKED' AND v.status='COMPLETED' AND (SELECT sum(amount) FROM cloud_emr.payments p WHERE p.hospital_id=i.hospital_id AND p."invoiceId"=i.id)=500)<>1 THEN RAISE EXCEPTION 'end-to-end reconciliation'; END IF;
 IF (SELECT count(*) FROM cloud_emr.payments WHERE reference LIKE 'ZC-HMO-COPAY:%')<>1 THEN RAISE EXCEPTION 'copay duplicate'; END IF;
END $$;
\echo [cloud-hmo-consult] PASS actual clinical source and native financial ledger
