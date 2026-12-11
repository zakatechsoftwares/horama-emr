\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_lab_releases)<>1 OR (SELECT count(*) FROM cloud_emr.cloud_hmo_lab_bills)<>1 THEN RAISE EXCEPTION 'lab release/invoice count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_lab_bills b JOIN cloud_emr.invoices i ON i.hospital_id=b.hospital_id AND i.id=b.invoice_id JOIN cloud_emr.investigations j ON j.hospital_id=b.hospital_id AND j.id=b.investigation_id JOIN cloud_emr.insurance_claims c ON c.hospital_id=i.hospital_id AND c."invoiceId"=i.id JOIN cloud_emr.cloud_hmo_consult_bills cb ON cb.hospital_id=b.hospital_id AND cb.encounter_id=b.encounter_id WHERE i.status='PAID' AND i."paidAmount"=600 AND i."balanceDue"=0 AND c.status='PAID' AND c."amountReceived"=450 AND j.status='COMPLETED' AND j."reviewedByScientist" AND cb.invoice_id<>i.id AND (SELECT sum(amount) FROM cloud_emr.payments p WHERE p.hospital_id=i.hospital_id AND p."invoiceId"=i.id)=600)<>1 THEN RAISE EXCEPTION 'lab source and payment reconciliation'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoice_lines WHERE cloud_investigation_id IN (SELECT investigation_id FROM cloud_emr.cloud_hmo_lab_releases))<>1 THEN RAISE EXCEPTION 'duplicate investigation line'; END IF;
END $$;
\echo [cloud-hmo-lab] PASS laboratory charge and independent consultation linkage
