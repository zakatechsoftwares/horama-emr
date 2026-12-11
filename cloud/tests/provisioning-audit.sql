\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-onboarding-67' AND status='PROVISIONING';
 IF h IS NULL OR (SELECT count(*) FROM cloud_core.hospital_onboarding)<>1 OR (SELECT count(*) FROM cloud_core.platform_onboarding_audit WHERE hospital_id=h AND action='HOSPITAL_PROVISIONING_REQUESTED')<>1 THEN RAISE EXCEPTION 'Provisioning audit mismatch';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.memberships WHERE hospital_id=h) OR EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h) OR EXISTS(SELECT 1 FROM cloud_emr.users WHERE hospital_id=h) OR EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id=h) THEN RAISE EXCEPTION 'Pending hospital must remain unactivated';END IF;
END $$;
