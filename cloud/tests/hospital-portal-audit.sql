\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-hardening-76' AND status='ACTIVE';
 IF h IS NULL OR (SELECT count(*) FROM cloud_core.hospital_export_events WHERE hospital_id=h)<>1 OR (SELECT count(*) FROM cloud_core.hospital_offboarding_requests WHERE hospital_id=h AND authority_reference='SYN-79')<>1 OR NOT EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h AND status='ACTIVE') THEN RAISE EXCEPTION 'Portal audit or service continuity mismatch';END IF;
END $$;
