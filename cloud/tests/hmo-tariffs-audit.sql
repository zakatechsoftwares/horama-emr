\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_hmo_tariffs)<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='HMO_TARIFF_CONFIGURED')<>2 THEN RAISE EXCEPTION 'tariff audit'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_tariffs t JOIN cloud_emr.cloud_hmo_tariffs u ON u.hospital_id=t.hospital_id AND u.plan_id=t.plan_id AND u.service_id=t.service_id AND u.id<>t.id AND u.effective_from<=t.effective_until AND u.effective_until>=t.effective_from) THEN RAISE EXCEPTION 'overlapping tariffs'; END IF;
END $$;
\echo [cloud-hmo-tariff] PASS immutable tariff periods and audit
