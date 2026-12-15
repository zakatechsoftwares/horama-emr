\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.admissions WHERE status='DISCHARGED' AND cloud_discharge_medications IS NOT NULL AND cloud_discharge_custody_at IS NOT NULL AND cloud_discharge_custody_by IS NOT NULL)<>2 THEN RAISE EXCEPTION 'reconciled discharge count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.admissions WHERE status='ACTIVE')<>0 THEN RAISE EXCEPTION 'active admission remains'; END IF;
 IF (SELECT count(*) FROM cloud_emr.beds WHERE status='OCCUPIED')<>0 THEN RAISE EXCEPTION 'occupied bed remains'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='DISCHARGE_MEDICATION_RECONCILED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='DISCHARGE_MEDICATION_CUSTODY_CONFIRMED')<>2 THEN RAISE EXCEPTION 'reconciliation audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.payments p JOIN cloud_emr.invoices i ON i.hospital_id=p.hospital_id AND i.id=p."invoiceId" WHERE i.notes='CLOUD_INPATIENT_MEDICATION') THEN RAISE EXCEPTION 'unexpected payment'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.shop_stock s WHERE s.quantity<>(SELECT coalesce(sum(l.quantity),0) FROM cloud_emr.cloud_shop_lots l WHERE l.hospital_id=s.hospital_id AND l.drug_id=s."drugItemId")) THEN RAISE EXCEPTION 'stock reconciliation mismatch'; END IF;
END $$;
\echo [cloud-discharge-reconcile] PASS two medication-reconciled discharges, all beds released, no payment or saleable stock return
