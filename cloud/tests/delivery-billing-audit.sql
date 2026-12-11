\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.invoices WHERE notes='CLOUD_DELIVERY')<>1 THEN RAISE EXCEPTION 'duplicate delivery invoice'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices i JOIN cloud_emr.labour_records r ON r.hospital_id=i.hospital_id AND r.id=i.cloud_delivery_record_id WHERE i.notes='CLOUD_DELIVERY' AND r.cloud_fetus_count=2 AND i."patientId"=r."patientId" AND i.status='PAID' AND i."paidAmount"=2500 AND i."balanceDue"=0 AND (SELECT sum(p.amount) FROM cloud_emr.payments p WHERE p.hospital_id=i.hospital_id AND p."invoiceId"=i.id)=i."paidAmount")<>1 THEN RAISE EXCEPTION 'delivery reconciliation'; END IF;
 IF (SELECT count(*) FROM cloud_emr.payments WHERE reference LIKE 'ZC-DELIVERY:%')<>1 THEN RAISE EXCEPTION 'duplicate payment'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoices i JOIN cloud_emr.labour_records r ON r.hospital_id=i.hospital_id AND r.id=i.cloud_delivery_record_id JOIN cloud_emr.anc_bookings b ON b.hospital_id=r.hospital_id AND b.id=r."ancBookingId" WHERE b."billingPlan"='ALL_INCLUSIVE') THEN RAISE EXCEPTION 'package charged'; END IF;
END $$;
\echo [cloud-delivery-billing] PASS one maternal invoice and exact settlement
