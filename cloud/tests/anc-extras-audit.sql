\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.anc_pelvic_assessments WHERE cloud_assessed_by IS NOT NULL)<>1 OR (SELECT count(*) FROM cloud_emr.anc_primary_assessments WHERE jsonb_array_length(cloud_fetal_findings)=2)<>1 THEN RAISE EXCEPTION 'pelvic/fetal mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices WHERE notes='CLOUD_ANC_BOOKING' AND cloud_anc_booking_id IS NOT NULL AND status='ISSUED' AND "paidAmount"=0)<>2 THEN RAISE EXCEPTION 'fee mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('ANC_PELVIC_RECORDED','ANC_FETAL_FINDINGS_RECORDED','ANC_BOOKING_FEE_ISSUED'))<>4 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-anc-extras] PASS one pelvic assessment, two fetal entries, two booking fees, four audit events
