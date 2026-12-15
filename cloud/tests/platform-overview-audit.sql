\set ON_ERROR_STOP on
DO $$ DECLARE h uuid;BEGIN
 SELECT id INTO h FROM cloud_core.hospitals WHERE slug='fictional-platform-71' AND status='ACTIVE';
 IF h IS NULL OR (SELECT count(*) FROM cloud_core.hospital_export_events)<>2 OR (SELECT count(*) FROM cloud_core.hospital_offboarding_requests WHERE hospital_id=h)<>1 OR (SELECT count(*) FROM cloud_core.hospital_offboarding_reviews WHERE hospital_id=h)<>1 THEN RAISE EXCEPTION 'Offboarding/export audit mismatch';END IF;
 IF has_schema_privilege('zak_cloud_control','cloud_core','USAGE') OR has_schema_privilege('zak_cloud_control','cloud_emr','USAGE') OR has_schema_privilege('zak_cloud_control','cloud_clinical','USAGE') THEN RAISE EXCEPTION 'Old control schema access retained';END IF;
 IF EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status<>'ACTIVE') OR NOT EXISTS(SELECT 1 FROM cloud_core.subscriptions WHERE hospital_id=h AND status='ACTIVE') THEN RAISE EXCEPTION 'Unexpected service restriction';END IF;
END $$;
