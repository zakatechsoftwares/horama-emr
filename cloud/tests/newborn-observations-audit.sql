\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_newborn_observations)<>2 OR (SELECT count(DISTINCT hospital_id) FROM cloud_emr.cloud_newborn_observations)<>2 THEN RAISE EXCEPTION 'observation count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_newborn_observations n JOIN cloud_emr.labour_delivery_outcome o ON o.hospital_id=n.hospital_id AND o.id=n.outcome_id WHERE n.newborn_id IS DISTINCT FROM o."babyPatientId" OR n.observed_at<o."deliveryDatetime" AT TIME ZONE 'UTC') THEN RAISE EXCEPTION 'birth linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='NEWBORN_OBSERVATION_RECORDED')<>2 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-newborn-observations] PASS two hospitals, exact newborn linkage and audit
