\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.theater_cases c WHERE c.status='COMPLETED' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_recovery r WHERE r.hospital_id=c.hospital_id AND r.case_id=c.id))<>2 THEN RAISE EXCEPTION 'completed case count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.status='COMPLETED' AND EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_recovery r WHERE r.hospital_id=c.hospital_id AND r.case_id=c.id) AND (EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_slots s WHERE s.hospital_id=c.hospital_id AND s.case_id=c.id) OR EXISTS(SELECT 1 FROM cloud_core.theatre_admission_holds h WHERE h.hospital_id=c.hospital_id AND h.case_id=c.id))) THEN RAISE EXCEPTION 'resource reconciliation'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_theatre_recovery WHERE stage='MEDICATION_ORDER' AND payload->>'prescriptionId' IS NOT NULL)<>1 THEN RAISE EXCEPTION 'medication link'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices i JOIN cloud_emr.cloud_theatre_outcomes o ON o.hospital_id=i.hospital_id AND o.case_id=i.cloud_theatre_case_id WHERE i.notes='CLOUD_THEATRE' AND o.outcome='PERFORMED' AND i.status='PAID' AND i."paidAmount"=1000 AND i."balanceDue"=0 AND (SELECT sum(p.amount) FROM cloud_emr.payments p WHERE p.hospital_id=i.hospital_id AND p."invoiceId"=i.id)=i."paidAmount")<>1 THEN RAISE EXCEPTION 'billing reconciliation'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices WHERE notes='CLOUD_THEATRE')<>1 OR (SELECT count(*) FROM cloud_emr.payments WHERE reference LIKE 'ZC-THEATRE:%')<>1 THEN RAISE EXCEPTION 'duplicate charge/payment'; END IF;
END $$;
\echo [cloud-theatre-completion] PASS recovery and surgical payment reconciliation
