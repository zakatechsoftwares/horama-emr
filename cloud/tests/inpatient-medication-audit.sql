\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.invoices WHERE notes='CLOUD_INPATIENT_MEDICATION' AND status='ISSUED' AND "paidAmount"=0 AND "balanceDue"="totalAmount" AND "totalAmount"=200 AND NOT "isClearedToQueue")<>2 THEN RAISE EXCEPTION 'inpatient invoice mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.prescriptions p JOIN cloud_emr.encounters e ON e.hospital_id=p.hospital_id AND e.id=p."encounterId" AND e."patientId"=p."patientId" WHERE e.type='INPATIENT' AND p.status='DISPENSED')<>2 THEN RAISE EXCEPTION 'inpatient prescription mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoice_lines l JOIN cloud_emr.invoices i ON i.hospital_id=l.hospital_id AND i.id=l."invoiceId" WHERE i.notes='CLOUD_INPATIENT_MEDICATION' AND l.cloud_prescription_line_id IS NOT NULL)<>2 THEN RAISE EXCEPTION 'invoice line mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.dispenses d JOIN cloud_emr.prescription_lines l ON l.hospital_id=d.hospital_id AND l.id=d."prescriptionLineId" JOIN cloud_emr.prescriptions p ON p.hospital_id=l.hospital_id AND p.id=l."prescriptionId" JOIN cloud_emr.encounters e ON e.hospital_id=p.hospital_id AND e.id=p."encounterId" WHERE e.type='INPATIENT')<>3 THEN RAISE EXCEPTION 'inpatient dispense count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.payments p JOIN cloud_emr.invoices i ON i.hospital_id=p.hospital_id AND i.id=p."invoiceId" WHERE i.notes='CLOUD_INPATIENT_MEDICATION') THEN RAISE EXCEPTION 'unexpected payment'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='INPATIENT_PRESCRIBED')<>2 THEN RAISE EXCEPTION 'audit count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.medication_administrations) THEN RAISE EXCEPTION 'unexpected medication administration'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.shop_stock s WHERE s.quantity<>(SELECT coalesce(sum(l.quantity),0) FROM cloud_emr.cloud_shop_lots l WHERE l.hospital_id=s.hospital_id AND l.drug_id=s."drugItemId")) THEN RAISE EXCEPTION 'unreconciled stock'; END IF;
END $$;
\echo [cloud-ip-meds] PASS two accrued invoices, two supplied prescriptions, three dispense events, no payment or administration
