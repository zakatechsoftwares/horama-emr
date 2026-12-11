\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_mar_doses)<>3 OR (SELECT count(*) FROM cloud_emr.cloud_mar_receipts)<>1 THEN RAISE EXCEPTION 'schedule/supply count mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.medication_administrations WHERE cloud_dose_id IS NOT NULL)<>3 OR (SELECT count(*) FROM cloud_emr.medication_administrations WHERE status='GIVEN' AND cloud_given_units=1 AND cloud_dispense_id IS NOT NULL)<>1 OR (SELECT count(*) FROM cloud_emr.medication_administrations WHERE status IN ('MISSED','REFUSED') AND cloud_given_units IS NULL AND cloud_dispense_id IS NULL)<>2 THEN RAISE EXCEPTION 'MAR status mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.medication_administrations m JOIN cloud_emr.cloud_mar_doses d ON d.hospital_id=m.hospital_id AND d.id=m.cloud_dose_id WHERE m."prescriptionLineId"<>d.line_id OR (m.status='GIVEN' AND m.cloud_given_units<>d.units) OR m."administeredAt" AT TIME ZONE 'UTC'<d.due_at) THEN RAISE EXCEPTION 'dose linkage mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='MAR_SCHEDULE_CREATED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='MAR_SUPPLY_RECEIVED')<>1 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='MAR_DOSE_RECORDED')<>3 THEN RAISE EXCEPTION 'MAR audit mismatch'; END IF;
END $$;
\echo [cloud-mar] PASS three scheduled doses, one received supply, all three legacy statuses and six audit records
