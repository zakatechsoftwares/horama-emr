\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-platform-68' AND status='ACTIVE';
 IF h IS NULL OR (SELECT count(*) FROM cloud_core.platform_staff_events WHERE hospital_id=h)<>3 OR (SELECT count(*) FROM cloud_core.hospital_activation_events WHERE hospital_id=h)<>1 OR (SELECT count(*) FROM cloud_core.hospital_profile_history WHERE hospital_id=h)<>2 OR (SELECT count(*) FROM cloud_core.platform_plan_versions WHERE family='SYNTHETIC')<>2 THEN RAISE EXCEPTION 'Platform audit mismatch';END IF;
 IF (SELECT count(*) FROM cloud_core.memberships WHERE hospital_id=h AND active AND role='HOSPITAL_ADMIN')<>1 OR (SELECT count(*) FROM cloud_core.memberships WHERE hospital_id=h AND NOT active AND role='STAFF')<>1 OR EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h) THEN RAISE EXCEPTION 'Staff or subscription state mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_core.plans WHERE code='SYNTHETIC_V1' AND monthly_minor_units=120000) THEN RAISE EXCEPTION 'Prior plan version changed';END IF;
END $$;
