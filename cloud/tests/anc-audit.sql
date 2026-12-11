\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.anc_bookings WHERE status='ACTIVE' AND cloud_source_encounter_id IS NOT NULL)<>2 THEN RAISE EXCEPTION 'booking count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anc_followup_visits WHERE cloud_request_id IS NOT NULL)<>4 THEN RAISE EXCEPTION 'followup count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='ANC_BOOKED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='ANC_FOLLOWUP_RECORDED')<>4 THEN RAISE EXCEPTION 'ANC audit mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.anc_followup_visits v JOIN cloud_emr.anc_bookings b ON b.hospital_id=v.hospital_id AND b.id=v."bookingId" WHERE v."seenById"<>b."bookingOfficerId") THEN RAISE EXCEPTION 'clinician mismatch'; END IF;
END $$;
\echo [cloud-anc] PASS two bookings, four followups and six audit records
