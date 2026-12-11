\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.anc_bookings WHERE cloud_assessment_completed_at IS NOT NULL)<>2 THEN RAISE EXCEPTION 'assessment completion mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anc_medical_history)<>2 OR (SELECT count(*) FROM cloud_emr.anc_primary_assessments)<>2 OR (SELECT count(*) FROM cloud_emr.anc_previous_pregnancies)<>2 THEN RAISE EXCEPTION 'assessment row count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anc_previous_pregnancies WHERE jsonb_array_length(babies)=2 AND "birthWeight"=babies->0->>'birthWeight')<>1 THEN RAISE EXCEPTION 'multiple outcome linkage'; END IF;
 IF (SELECT count(*) FROM cloud_emr.anc_primary_assessments a JOIN cloud_emr.anc_bookings b ON b.hospital_id=a.hospital_id AND b.id=a."bookingId" WHERE a."assessedById"=b."bookingOfficerId" AND b.cloud_assessment_completed_at IS NOT NULL)<>2 THEN RAISE EXCEPTION 'clinician mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='ANC_INITIAL_ASSESSMENT_RECORDED')<>2 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-anc-assessment] PASS two complete assessments, two prior pregnancies and matching audit
