\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.investigations WHERE cloud_request_id IS NOT NULL AND status='PENDING' AND NOT "committedEarly")<>2 THEN RAISE EXCEPTION 'unexpected investigation count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.prescriptions WHERE cloud_request_id IS NOT NULL AND status='PENDING')<>2 OR (SELECT count(*) FROM cloud_emr.prescription_lines WHERE status='PENDING' AND "dispensedQty"=0)<>2 THEN RAISE EXCEPTION 'unexpected prescription count'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.investigations i JOIN cloud_emr.encounters e ON e.hospital_id=i.hospital_id AND e.id=i."encounterId" WHERE i."patientId"<>e."patientId" OR i."orderedById"<>e."doctorId" OR e.status<>'DRAFT') THEN RAISE EXCEPTION 'invalid investigation linkage'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.prescriptions p JOIN cloud_emr.encounters e ON e.hospital_id=p.hospital_id AND e.id=p."encounterId" WHERE p."patientId"<>e."patientId" OR p."doctorId"<>e."doctorId" OR e.status<>'DRAFT') THEN RAISE EXCEPTION 'invalid prescription linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='INVESTIGATION_DRAFT_ORDERED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='PRESCRIPTION_DRAFT_ORDERED')<>2 THEN RAISE EXCEPTION 'missing order audit'; END IF;
 IF (SELECT count(*) FROM cloud_emr.invoices)<>4 OR (SELECT count(*) FROM cloud_emr.payments)<>2 THEN RAISE EXCEPTION 'draft orders changed billing'; END IF;
END $$;
\echo [cloud-orders] PASS persisted tenant/actor/patient linkage, two draft labs and prescriptions, no extra invoice or payment
