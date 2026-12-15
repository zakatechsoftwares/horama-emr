\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_fracture_followups)<>1 OR (SELECT count(*) FROM cloud_emr.cloud_physio_referrals)<>1 OR (SELECT count(*) FROM cloud_emr.physio_sessions WHERE cloud_referral_id IS NOT NULL)<>2 THEN RAISE EXCEPTION 'rehab count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('FRACTURE_FOLLOWUP_RECORDED','PHYSIO_REFERRAL_CREATED','PHYSIO_SESSION_RECORDED'))<>4 THEN RAISE EXCEPTION 'rehab audit'; END IF;
END $$;
