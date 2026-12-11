-- WHO LCG threshold review candidate; explicit shadow evaluation, no clinical notifications.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.labour_observations ADD UNIQUE(hospital_id,id,"labourRecordId");
ALTER TABLE cloud_emr.labour_alerts_log ADD COLUMN cloud_rule_version text, ADD COLUMN cloud_fetus_number int CHECK(cloud_fetus_number BETWEEN 0 AND 20), ADD COLUMN cloud_review_notes text;
ALTER TABLE cloud_emr.labour_alerts_log ADD FOREIGN KEY(hospital_id,"observationId","labourRecordId") REFERENCES cloud_emr.labour_observations(hospital_id,id,"labourRecordId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_lcg_alert_once ON cloud_emr.labour_alerts_log(hospital_id,"observationId","alertCode",cloud_fetus_number,cloud_rule_version) WHERE cloud_rule_version IS NOT NULL;
CREATE TABLE cloud_emr.cloud_lcg_evaluations(hospital_id uuid NOT NULL,observation_id text NOT NULL,record_id text NOT NULL,rule_version text NOT NULL,actor_id text NOT NULL,evaluated_at timestamptz NOT NULL DEFAULT clock_timestamp(),alert_count int NOT NULL CHECK(alert_count>=0),PRIMARY KEY(hospital_id,observation_id,rule_version),FOREIGN KEY(hospital_id,observation_id,record_id) REFERENCES cloud_emr.labour_observations(hospital_id,id,"labourRecordId") ON DELETE RESTRICT,FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT);
ALTER TABLE cloud_emr.cloud_lcg_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_lcg_evaluations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_lcg_evaluations FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY lcg_eval_read ON cloud_emr.cloud_lcg_evaluations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.labour_records r WHERE r.hospital_id=cloud_lcg_evaluations.hospital_id AND r.id=cloud_lcg_evaluations.record_id));
CREATE POLICY lcg_eval_insert ON cloud_emr.cloud_lcg_evaluations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_emr.labour_actor(record_id,'CLINICIAN'));
CREATE POLICY lcg_alert_read ON cloud_emr.labour_alerts_log FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_rule_version IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.labour_records r WHERE r.hospital_id=labour_alerts_log.hospital_id AND r.id=labour_alerts_log."labourRecordId"));
CREATE POLICY lcg_alert_insert ON cloud_emr.labour_alerts_log FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_rule_version='WHO-LCG-2021-shadow-v1' AND cloud_fetus_number IS NOT NULL AND cloud_emr.labour_actor("labourRecordId",'CLINICIAN') IS NOT NULL AND "acknowledgedById" IS NULL AND "acknowledgedAt" IS NULL AND NOT "escalatedToDoctor");
CREATE POLICY lcg_alert_ack ON cloud_emr.labour_alerts_log FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_rule_version IS NOT NULL AND "acknowledgedAt" IS NULL AND cloud_emr.labour_actor("labourRecordId",'CLINICIAN') IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_rule_version IS NOT NULL AND "acknowledgedById"=cloud_emr.labour_actor("labourRecordId",'CLINICIAN') AND "acknowledgedAt" IS NOT NULL AND "actionTaken" IS NOT NULL AND cloud_review_notes IS NOT NULL);
CREATE POLICY lcg_alert_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action IN ('LCG_SHADOW_EVALUATED','LCG_SHADOW_REVIEW_RECORDED') AND "entityId" IS NOT NULL);
-- Each rule is independently evaluated; NULL is not reassuring or abnormal.
CREATE FUNCTION cloud_core.lcg_numeric_rules(d jsonb) RETURNS TABLE(code text,param text,observed text,threshold text) LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT v.code,v.param,d->>v.param,v.threshold FROM (VALUES
 ('PULSE_LOW','pulseBpm','<60',60::numeric,'LT'),('PULSE_HIGH','pulseBpm','>=120',120,'GE'),
 ('SBP_LOW','systolicBp','<80',80,'LT'),('SBP_HIGH','systolicBp','>=140',140,'GE'),('DBP_HIGH','diastolicBp','>=90',90,'GE'),
 ('TEMP_LOW','temperatureC','<35',35,'LT'),('TEMP_HIGH','temperatureC','>=37.5',37.5,'GE'),
 ('CONTRACTION_LOW','contractionsPer10Min','<=2',2,'LE'),('CONTRACTION_HIGH','contractionsPer10Min','>5',5,'GT'),
 ('CONTRACTION_SHORT','contractionDurationSec','<20',20,'LT'),('CONTRACTION_LONG','contractionDurationSec','>60',60,'GT'),
 ('FHR_LOW','fhrBaseline','<110',110,'LT'),('FHR_HIGH','fhrBaseline','>=160',160,'GE')
 ) v(code,param,threshold,lim,op) WHERE CASE WHEN jsonb_typeof(d->v.param)='number' THEN CASE v.op WHEN 'LT' THEN (d->>v.param)::numeric<v.lim WHEN 'GE' THEN (d->>v.param)::numeric>=v.lim WHEN 'LE' THEN (d->>v.param)::numeric<=v.lim WHEN 'GT' THEN (d->>v.param)::numeric>v.lim END ELSE false END
$$;
CREATE FUNCTION cloud_core.lcg_text_rules(d jsonb) RETURNS TABLE(code text,param text,observed text,threshold text) LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT v.code,v.param,d->>v.param,v.threshold FROM (VALUES
 ('FHR_DECEL_LATE','fhrDeceleration',ARRAY['L'],'L'),('POSITION_POSTER','fetalPosition',ARRAY['P'],'P'),('POSITION_TRANS','fetalPosition',ARRAY['T'],'T'),
 ('FLUID_MECONIUM','amnioticFluid',ARRAY['M+++'],'M+++'),('FLUID_BLOOD','amnioticFluid',ARRAY['B'],'B'),
 ('CAPUT_SEVERE','caput',ARRAY['+++'],'+++'),('MOULDING_SEVERE','moulding',ARRAY['+++'],'+++'),
 ('URINE_PROTEIN','urineProtein',ARRAY['++','+++','++++','P++','P+++','P++++'],'++ or higher'),('URINE_ACETONE','urineAcetone',ARRAY['++','+++','++++','A++','A+++','A++++'],'++ or higher'),
 ('POSTURE_SUPINE','posture',ARRAY['SP'],'SP'),('COMPANION_NOT_PRESENT','birthCompanion',ARRAY['N'],'N'),('PAIN_RELIEF_NOT_PROVIDED','painRelief',ARRAY['N'],'N'),('ORAL_FLUID_NOT_PROVIDED','oralFluids',ARRAY['N'],'N')
 ) v(code,param,values,threshold) WHERE d->>v.param=ANY(v.values)
$$;
REVOKE ALL ON FUNCTION cloud_core.lcg_numeric_rules(jsonb),cloud_core.lcg_text_rules(jsonb) FROM PUBLIC;
CREATE FUNCTION cloud_emr.evaluate_lcg_shadow(p_observation text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; o cloud_emr.labour_observations%ROWTYPE; r cloud_emr.labour_records%ROWTYPE; d jsonb; f jsonb; entry record; total int:=0; fetus int; lag_limit numeric; lag_hours numeric; first_same timestamp; boundary timestamp; rule_version constant text:='WHO-LCG-2021-shadow-v1';
BEGIN
 IF coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 SELECT * INTO o FROM cloud_emr.labour_observations WHERE hospital_id=tenant AND id=p_observation AND cloud_request_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned observation not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=o."labourRecordId";
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||r."admissionId",0));
 actor:=cloud_emr.labour_actor(r.id,'CLINICIAN');
 IF actor IS NULL THEN RAISE EXCEPTION 'Assigned active labour required' USING ERRCODE='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_lcg_evaluations e WHERE e.hospital_id=tenant AND e.observation_id=o.id AND e.rule_version='WHO-LCG-2021-shadow-v1') THEN RAISE EXCEPTION 'Observation already evaluated' USING ERRCODE='23505'; END IF;
 d:=to_jsonb(o)-'fhrBaseline'-'fhrDeceleration'-'fetalPosition';
 -- Shared fields are not falsely attributed to a particular fetus in multiple pregnancy.
 FOR entry IN SELECT * FROM cloud_core.lcg_numeric_rules(d) UNION ALL SELECT * FROM cloud_core.lcg_text_rules(d) LOOP
  INSERT INTO cloud_emr.labour_alerts_log(hospital_id,id,"labourRecordId","observationId","alertCode","alertDescription",parameter,"observedValue","alertThreshold",cloud_rule_version,cloud_fetus_number) VALUES(tenant,gen_random_uuid()::text,r.id,o.id,entry.code,'Recorded finding meets candidate LCG review threshold',entry.param,entry.observed,entry.threshold,rule_version,0);
  total:=total+1;
 END LOOP;
 FOR f IN SELECT value FROM jsonb_array_elements(CASE WHEN r.cloud_fetus_count=1 THEN jsonb_build_array(jsonb_build_object('fetusNumber',1,'fhrBaseline',o."fhrBaseline",'fhrDeceleration',o."fhrDeceleration",'fetalPosition',o."fetalPosition")) ELSE o.cloud_fetal_findings END) LOOP
  fetus:=(f->>'fetusNumber')::int;
  FOR entry IN SELECT * FROM cloud_core.lcg_numeric_rules(f) UNION ALL SELECT * FROM cloud_core.lcg_text_rules(f) LOOP
   INSERT INTO cloud_emr.labour_alerts_log(hospital_id,id,"labourRecordId","observationId","alertCode","alertDescription",parameter,"observedValue","alertThreshold",cloud_rule_version,cloud_fetus_number) VALUES(tenant,gen_random_uuid()::text,r.id,o.id,entry.code,'Fetal finding meets candidate LCG review threshold',entry.param,entry.observed,entry.threshold,rule_version,fetus);
   total:=total+1;
  END LOOP;
 END LOOP;
 -- Historical review only when explicit active-first-stage exams show repeated same dilation.
 -- Reset at any earlier different dilation or documented non-first-stage exam; never infer from onset.
 lag_limit:=CASE o."cervicalDilatationCm" WHEN 5 THEN 6 WHEN 6 THEN 5 WHEN 7 THEN 3 WHEN 8 THEN 2.5 WHEN 9 THEN 2 END;
 IF lag_limit IS NOT NULL AND o.stage='ACTIVE_FIRST' THEN
  SELECT max(x."observationTime") INTO boundary FROM cloud_emr.labour_observations x WHERE x.hospital_id=tenant AND x."labourRecordId"=r.id AND x."observationTime"<=o."observationTime" AND ((x."cervicalDilatationCm" IS NOT NULL AND x."cervicalDilatationCm"<>o."cervicalDilatationCm") OR (x.stage IS NOT NULL AND x.stage<>'ACTIVE_FIRST'));
  SELECT min(x."observationTime") INTO first_same FROM cloud_emr.labour_observations x WHERE x.hospital_id=tenant AND x."labourRecordId"=r.id AND x."observationTime"<=o."observationTime" AND (boundary IS NULL OR x."observationTime">boundary) AND x.stage='ACTIVE_FIRST' AND x."cervicalDilatationCm"=o."cervicalDilatationCm";
  lag_hours:=extract(epoch FROM(o."observationTime"-first_same))/3600;
  IF lag_hours>=lag_limit THEN
   INSERT INTO cloud_emr.labour_alerts_log(hospital_id,id,"labourRecordId","observationId","alertCode","alertDescription",parameter,"observedValue","alertThreshold",cloud_rule_version,cloud_fetus_number) VALUES(tenant,gen_random_uuid()::text,r.id,o.id,'CERVIX_NO_PROGRESS','Repeated documented dilation meets candidate elapsed-time review threshold','cervicalDilatationCm',o."cervicalDilatationCm"||' cm; '||round(lag_hours,2)||' h','>= '||lag_limit||' h',rule_version,0);
   total:=total+1;
  END IF;
 END IF;
 INSERT INTO cloud_emr.cloud_lcg_evaluations(hospital_id,observation_id,record_id,rule_version,actor_id,alert_count) VALUES(tenant,o.id,r.id,rule_version,actor,total);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LCG_SHADOW_EVALUATED','LabourObservation',o.id);
 RETURN jsonb_build_object('observationId',o.id,'alertCount',total,'mode','SHADOW','clinicalClearanceGranted',false,'notificationSent',false,'comprehensiveEvaluation',false);
END $$;
CREATE FUNCTION cloud_emr.review_lcg_shadow(p_alert text,p_assessment text,p_action text,p_escalated boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); a cloud_emr.labour_alerts_log%ROWTYPE; r cloud_emr.labour_records%ROWTYPE; actor text; n int;
BEGIN
 IF coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_assessment,''))) NOT BETWEEN 1 AND 12000 OR length(trim(coalesce(p_action,''))) NOT BETWEEN 1 AND 12000 OR p_escalated IS NULL THEN RAISE EXCEPTION 'Explicit assessment, action and escalation attestation required' USING ERRCODE='22023'; END IF;
 SELECT * INTO a FROM cloud_emr.labour_alerts_log WHERE hospital_id=tenant AND id=p_alert AND cloud_rule_version IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned alert not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=a."labourRecordId";
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||r."admissionId",0));
 actor:=cloud_emr.labour_actor(r.id,'CLINICIAN');
 IF actor IS NULL THEN RAISE EXCEPTION 'Assigned active labour required' USING ERRCODE='P0002'; END IF;
 UPDATE cloud_emr.labour_alerts_log SET "acknowledgedById"=actor,"acknowledgedAt"=clock_timestamp() AT TIME ZONE 'UTC',"actionTaken"=p_action,cloud_review_notes=p_assessment,"escalatedToDoctor"=p_escalated WHERE hospital_id=tenant AND id=p_alert AND "acknowledgedAt" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Review already recorded' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LCG_SHADOW_REVIEW_RECORDED','LabourAlertLog',p_alert);
 RETURN jsonb_build_object('alertId',p_alert,'acknowledged',true,'escalationAttested',p_escalated,'notificationSent',false,'resolved',false);
END $$;
CREATE FUNCTION cloud_emr.read_lcg_shadow(p_record text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); a jsonb; e jsonb;
BEGIN
 IF coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=p_record AND cloud_fetus_count IS NOT NULL) THEN RAISE EXCEPTION 'Assigned labour record not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id' ORDER BY "triggeredAt",id),'[]'::jsonb) INTO a FROM cloud_emr.labour_alerts_log x WHERE hospital_id=tenant AND "labourRecordId"=p_record AND cloud_rule_version IS NOT NULL;
 SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id' ORDER BY evaluated_at,observation_id),'[]'::jsonb) INTO e FROM cloud_emr.cloud_lcg_evaluations x WHERE hospital_id=tenant AND record_id=p_record;
 RETURN jsonb_build_object('recordId',p_record,'mode','SHADOW','alerts',a,'evaluations',e,'clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.evaluate_lcg_shadow(text),cloud_emr.review_lcg_shadow(text,text,text,boolean),cloud_emr.read_lcg_shadow(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.evaluate_lcg_shadow(text),cloud_emr.review_lcg_shadow(text,text,text,boolean),cloud_emr.read_lcg_shadow(text) TO zak_cloud_runtime;
COMMIT;
