\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.hmo_companies WHERE cloud_code IS NOT NULL)<>2 OR (SELECT count(*) FROM cloud_emr.cloud_hmo_plans)<>2 THEN RAISE EXCEPTION 'configuration count';END IF;
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_config_history)<>6 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action IN ('HMO_COMPANY_CONFIGURED','HMO_PLAN_CONFIGURED'))<>6 THEN RAISE EXCEPTION 'audit count';END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_plans p JOIN cloud_emr.hmo_companies c ON c.hospital_id=p.hospital_id AND c.id=p.company_id WHERE p.active AND NOT c."isActive") THEN RAISE EXCEPTION 'active plan under inactive company';END IF;
END $$;
\echo [cloud-hmo-config] PASS native company and plan history audit
