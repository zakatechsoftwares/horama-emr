\set ON_ERROR_STOP on
DO $$ BEGIN
 IF (SELECT count(*) FROM cloud_emr.cloud_lcg_evaluations)<>2 OR (SELECT sum(alert_count) FROM cloud_emr.cloud_lcg_evaluations)<>8 THEN RAISE EXCEPTION 'evaluation mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.labour_alerts_log WHERE cloud_rule_version='WHO-LCG-2021-shadow-v1')<>8 THEN RAISE EXCEPTION 'alert count'; END IF;
 IF (SELECT count(*) FROM cloud_emr.labour_alerts_log WHERE cloud_rule_version IS NOT NULL AND "acknowledgedAt" IS NOT NULL AND "escalatedToDoctor" AND cloud_review_notes IS NOT NULL)<>1 THEN RAISE EXCEPTION 'review mismatch'; END IF;
 IF (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='LCG_SHADOW_EVALUATED')<>2 OR (SELECT count(*) FROM cloud_emr.audit_logs WHERE action='LCG_SHADOW_REVIEW_RECORDED')<>1 THEN RAISE EXCEPTION 'audit mismatch'; END IF;
END $$;
\echo [cloud-lcg] PASS alert and response audit
