\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_rx_bills b JOIN cloud_emr.invoices i ON i.hospital_id=b.hospital_id AND i.id=b.invoice_id JOIN cloud_emr.insurance_claims c ON c.hospital_id=i.hospital_id AND c."invoiceId"=i.id JOIN cloud_emr.invoice_lines l ON l.hospital_id=i.hospital_id AND l."invoiceId"=i.id WHERE i.status='PAID' AND i."paidAmount"=300 AND i."balanceDue"=0 AND c.status='PAID' AND c."amountReceived"=240 AND l.cloud_prescription_line_id=b.prescription_line_id AND l."drugItemId"='drug-a')<>1 THEN RAISE EXCEPTION 'medication reconciliation'; END IF;
 IF (SELECT quantity FROM cloud_emr.cloud_shop_lots WHERE id='hmo-lot-a')<>0 OR (SELECT count(*) FROM cloud_emr.dispenses WHERE cloud_lot_id='hmo-lot-a')<>1 THEN RAISE EXCEPTION 'stock reconciliation'; END IF;
END $$;
\echo [cloud-hmo-rx] PASS exact dispense and insurance invoice
