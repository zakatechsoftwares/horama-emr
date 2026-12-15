\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT quantity FROM cloud_emr.shop_stock WHERE id='stock-a')<>2 OR (SELECT quantity FROM cloud_emr.shop_stock WHERE id='stock-b')<>0 THEN RAISE EXCEPTION 'aggregate stock mismatch'; END IF;
 IF (SELECT quantity FROM cloud_emr.cloud_shop_lots WHERE id='lot-expired')<>2 OR (SELECT quantity FROM cloud_emr.cloud_shop_lots WHERE id='lot-a')<>0 OR (SELECT quantity FROM cloud_emr.cloud_shop_lots WHERE id='lot-b')<>0 THEN RAISE EXCEPTION 'lot stock mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.dispenses WHERE cloud_request_id IS NOT NULL)<>4 OR (SELECT sum(quantity) FROM cloud_emr.dispenses WHERE cloud_request_id IS NOT NULL)<>6 THEN RAISE EXCEPTION 'dispense totals'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.dispenses d JOIN cloud_emr.cloud_shop_lots l ON l.hospital_id=d.hospital_id AND l.id=d.cloud_lot_id WHERE d."batchNumber"<>l.batch_number OR d."expiryDate"::date<>l.expiry_date) THEN RAISE EXCEPTION 'batch provenance mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.prescription_lines l WHERE l."dispensedQty"<>(SELECT coalesce(sum(d.quantity),0) FROM cloud_emr.dispenses d WHERE d.hospital_id=l.hospital_id AND d."prescriptionLineId"=l.id)) THEN RAISE EXCEPTION 'line dispense mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='PRESCRIPTION_DISPENSED')<>4 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-pharmacy] PASS stock/lot reconciliation, four dispense events, six units and matching audit
