\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-bootstrap-81' AND status='ACTIVE';
 IF h IS NULL OR (SELECT count(*) FROM cloud_core.hospital_initial_setup WHERE hospital_id=h)<>1 OR (SELECT count(*) FROM cloud_emr.services WHERE hospital_id=h AND category='REGISTRATION' AND price=0)<>1 OR (SELECT count(*) FROM cloud_emr.patients WHERE hospital_id=h)<>1 OR (SELECT count(*) FROM cloud_emr.visits WHERE hospital_id=h AND status='WAITING_TRIAGE')<>1 OR EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h) THEN RAISE EXCEPTION 'Bootstrap audit mismatch';END IF;
END $$;
