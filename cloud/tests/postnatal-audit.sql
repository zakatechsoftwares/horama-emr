\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.labour_delivery_outcome o JOIN cloud_emr.labour_records r ON r.hospital_id=o.hospital_id AND r.id=o."labourRecordId" JOIN cloud_emr.patients p ON p.hospital_id=o.hospital_id AND p.id=o."babyPatientId" AND p."guardianPatientId"=r."patientId" AND p.dob=o."deliveryDatetime")<>2 THEN RAISE EXCEPTION 'newborn linkage mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anc_pelvic_assessments WHERE cloud_postnatal_by IS NOT NULL AND "assessmentDate" IS NULL AND "postnatalDate" IS NOT NULL)<>2 THEN RAISE EXCEPTION 'maternal assessment mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='NEWBORN_LINKED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='MATERNAL_POSTNATAL_RECORDED')<>2 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-postnatal] PASS two newborn links and two maternal postnatal assessments
