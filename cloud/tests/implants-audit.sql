\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.implant_receipts WHERE cloud_request_id IS NOT NULL)<>2 OR (SELECT count(*) FROM cloud_emr.implant_usage_records WHERE cloud_receipt_id IS NOT NULL)<>1 THEN RAISE EXCEPTION 'implant receipt/use count';END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.implant_items i JOIN cloud_emr.implant_stock s ON s.hospital_id=i.hospital_id AND s."implantItemId"=i.id WHERE i.cloud_created AND s.quantity<>(SELECT count(*) FROM cloud_emr.implant_receipts r WHERE r.hospital_id=i.hospital_id AND r."implantItemId"=i.id AND r.cloud_request_id IS NOT NULL)-(SELECT count(*) FROM cloud_emr.implant_usage_records u WHERE u.hospital_id=i.hospital_id AND u."implantItemId"=i.id AND u.cloud_receipt_id IS NOT NULL)) THEN RAISE EXCEPTION 'stock ledger mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('IMPLANT_ITEM_CREATED','IMPLANT_UNIT_RECEIVED','IMPLANT_UNIT_USED'))<>4 THEN RAISE EXCEPTION 'implant audit mismatch';END IF;
END $$;
