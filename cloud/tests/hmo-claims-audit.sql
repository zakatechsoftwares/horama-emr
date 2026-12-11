\set ON_ERROR_STOP on
DROP FUNCTION cloud_emr.ci_hmo_claim_enrolment();
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_claim_snapshot)<>2 OR (SELECT count(*) FROM cloud_emr.insurance_claims WHERE notes='CLOUD_HMO_CLAIM' AND status='PAID' AND "amountReceived"=800)<>1 OR (SELECT count(*) FROM cloud_emr.insurance_claims WHERE notes='CLOUD_HMO_CLAIM' AND status='REJECTED' AND "amountReceived" IS NULL)<>1 THEN RAISE EXCEPTION 'claim states'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_remittances)<>1 OR (SELECT count(*) FROM cloud_emr.payments WHERE reference LIKE 'ZC-HMO:%')<>1 OR (SELECT count(*) FROM cloud_emr.cloud_hmo_batches)<>1 THEN RAISE EXCEPTION 'remittance or batch count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices i JOIN cloud_emr.cloud_hmo_claim_snapshot s ON s.hospital_id=i.hospital_id AND s.invoice_id=i.id WHERE i.status='PAID' AND i."paidAmount"=1000 AND i."balanceDue"=0 AND (SELECT sum(p.amount) FROM cloud_emr.payments p WHERE p.hospital_id=i.hospital_id AND p."invoiceId"=i.id)=i."paidAmount")<>1 THEN RAISE EXCEPTION 'paid ledger mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_claim_events)<>8 THEN RAISE EXCEPTION 'claim events'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_claim_snapshot s JOIN cloud_emr.patients p ON p.hospital_id=s.hospital_id AND p.id=s.patient_id WHERE p."paymentType"<>'OUT_OF_POCKET') THEN RAISE EXCEPTION 'clinical billing type changed'; END IF;
END $$;
\echo [cloud-hmo-claims] PASS full ledger reconciliation, rejection, batches, unchanged clinical billing type
