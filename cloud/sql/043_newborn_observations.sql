-- Immediate newborn observations during maternal postnatal admission.
-- Separate from native admission-based NeonatalObservation (SCBU).
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.newborn_obs_text(p jsonb,k text,m integer) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $$ SELECT coalesce(jsonb_typeof(p->k)='string' AND length(trim(p->>k)) BETWEEN 1 AND m,false) $$;
REVOKE ALL ON FUNCTION cloud_core.newborn_obs_text(jsonb,text,integer) FROM PUBLIC;
ALTER TABLE cloud_emr.labour_delivery_outcome ADD UNIQUE(hospital_id,id,"babyPatientId");
CREATE TABLE cloud_emr.cloud_newborn_observations(
 hospital_id uuid NOT NULL,id text NOT NULL,outcome_id text NOT NULL,newborn_id text NOT NULL,actor_id text NOT NULL,observed_at timestamptz NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),request_id uuid NOT NULL, findings jsonb NOT NULL CHECK(jsonb_typeof(findings)='object'),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,request_id),
 FOREIGN KEY(hospital_id,outcome_id,newborn_id) REFERENCES cloud_emr.labour_delivery_outcome(hospital_id,id,"babyPatientId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,newborn_id) REFERENCES cloud_emr.patients(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
CREATE INDEX cloud_newborn_observation_history ON cloud_emr.cloud_newborn_observations(hospital_id,outcome_id,observed_at,id);
ALTER TABLE cloud_emr.cloud_newborn_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_newborn_observations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_newborn_observations FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY newborn_obs_read ON cloud_emr.cloud_newborn_observations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.labour_delivery_outcome o JOIN cloud_emr.labour_records r ON r.hospital_id=o.hospital_id AND r.id=o."labourRecordId" WHERE o.hospital_id=cloud_newborn_observations.hospital_id AND o.id=cloud_newborn_observations.outcome_id AND o."babyPatientId"=cloud_newborn_observations.newborn_id AND r.status='DELIVERED' AND (r."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') OR EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=r.hospital_id AND a.id=r."admissionId" AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId")))));
CREATE POLICY newborn_obs_insert ON cloud_emr.cloud_newborn_observations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND EXISTS(SELECT 1 FROM cloud_emr.labour_delivery_outcome o JOIN cloud_emr.labour_records r ON r.hospital_id=o.hospital_id AND r.id=o."labourRecordId" JOIN cloud_emr.admissions a ON a.hospital_id=r.hospital_id AND a.id=r."admissionId" WHERE o.hospital_id=cloud_newborn_observations.hospital_id AND o.id=cloud_newborn_observations.outcome_id AND o."babyPatientId"=cloud_newborn_observations.newborn_id AND o.cloud_newborn_registered_at IS NOT NULL AND o."babyOutcome" IN ('LIVE_BIRTH','Live Birth','Live birth','Alive') AND r.status='DELIVERED' AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL AND (r."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward(a."wardId"))));
CREATE POLICY newborn_obs_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action='NEWBORN_OBSERVATION_RECORDED' AND entity='LabourDeliveryOutcome' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.record_newborn_observation(p_outcome text,p_at timestamptz,p_findings jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); o cloud_emr.labour_delivery_outcome%ROWTYPE; r cloud_emr.labour_records%ROWTYPE; k text; n numeric; oid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_at IS NULL OR NOT isfinite(p_at) OR p_at>clock_timestamp() OR jsonb_typeof(p_findings) IS DISTINCT FROM 'object' OR octet_length(p_findings::text)>20000 OR NOT cloud_core.newborn_obs_text(p_findings,'notes',4000) OR NOT EXISTS(SELECT 1 FROM jsonb_object_keys(p_findings) j WHERE j<>'notes') THEN RAISE EXCEPTION 'Observed findings, notes and valid timestamp required' USING ERRCODE='22023'; END IF;
 FOR k IN SELECT key FROM jsonb_each(p_findings) WHERE key<>'notes' LOOP
  IF k IN ('temperature','heartRate','respiratoryRate','spo2','bloodGlucose','weightG','feedVolumeMl','ivFluidMl') THEN
   IF jsonb_typeof(p_findings->k)<>'number' THEN RAISE EXCEPTION 'Numeric finding required' USING ERRCODE='22023'; END IF;
   n:=(p_findings->>k)::numeric;
   IF n<0 OR (k IN ('heartRate','respiratoryRate','weightG') AND n<>trunc(n)) OR (k='temperature' AND n>99.9) OR (k='spo2' AND n>100) OR (k IN ('heartRate','respiratoryRate','bloodGlucose') AND n>1000) OR (k IN ('weightG','feedVolumeMl','ivFluidMl') AND n>100000) THEN RAISE EXCEPTION 'Finding outside storage bounds' USING ERRCODE='22023'; END IF;
  ELSIF k IN ('urine','apnoea','phototherapy') THEN
   IF jsonb_typeof(p_findings->k)<>'boolean' THEN RAISE EXCEPTION 'Explicit boolean required' USING ERRCODE='22023'; END IF;
  ELSIF k IN ('oxygen','feedType','vomitAspirate','stool','jaundice','cotOrIncubator') THEN
   IF NOT cloud_core.newborn_obs_text(p_findings,k,1000) THEN RAISE EXCEPTION 'Explicit finding required' USING ERRCODE='22023'; END IF;
  ELSE RAISE EXCEPTION 'Unexpected finding field' USING ERRCODE='22023'; END IF;
 END LOOP;
 SELECT * INTO o FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND id=p_outcome AND cloud_baby_number IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivery outcome not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=o."labourRecordId" AND status='DELIVERED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivered record not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||r."admissionId",0));
 SELECT * INTO o FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND id=p_outcome;
 IF o."babyPatientId" IS NULL OR o.cloud_newborn_registered_at IS NULL OR o."babyOutcome" NOT IN ('LIVE_BIRTH','Live Birth','Live birth','Alive') THEN RAISE EXCEPTION 'Registered live-born newborn required' USING ERRCODE='23505'; END IF;
 IF p_at<o."deliveryDatetime" AT TIME ZONE 'UTC' THEN RAISE EXCEPTION 'Observation predates birth' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=tenant AND a.id=r."admissionId" AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL AND (r."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward(a."wardId"))) THEN RAISE EXCEPTION 'Active assigned postnatal admission required' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.cloud_newborn_observations(hospital_id,id,outcome_id,newborn_id,actor_id,observed_at,request_id,findings) VALUES(tenant,oid,o.id,o."babyPatientId",actor,p_at,p_request,p_findings);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'NEWBORN_OBSERVATION_RECORDED','LabourDeliveryOutcome',o.id);
 RETURN jsonb_build_object('id',oid,'outcomeId',o.id,'newbornId',o."babyPatientId",'clinicalAlertsEvaluated',false);
END $$;
CREATE FUNCTION cloud_emr.read_newborn_observations(p_outcome text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); o cloud_emr.labour_delivery_outcome%ROWTYPE; result jsonb;
BEGIN
 IF coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 SELECT x.* INTO o FROM cloud_emr.labour_delivery_outcome x JOIN cloud_emr.labour_records r ON r.hospital_id=x.hospital_id AND r.id=x."labourRecordId" WHERE x.hospital_id=tenant AND x.id=p_outcome AND x."babyPatientId" IS NOT NULL AND x.cloud_newborn_registered_at IS NOT NULL AND r.status='DELIVERED' AND (r."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') OR EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=r.hospital_id AND a.id=r."admissionId" AND a.status='ACTIVE' AND cloud_core.assigned_ward(a."wardId")));
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned newborn not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id'-'request_id' ORDER BY observed_at,id),'[]'::jsonb) INTO result FROM cloud_emr.cloud_newborn_observations x WHERE hospital_id=tenant AND outcome_id=o.id;
 RETURN jsonb_build_object('outcomeId',o.id,'newbornId',o."babyPatientId",'observations',result,'clinicalAlertsEvaluated',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_newborn_observation(text,timestamptz,jsonb,uuid),cloud_emr.read_newborn_observations(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_newborn_observation(text,timestamptz,jsonb,uuid),cloud_emr.read_newborn_observations(text) TO zak_cloud_runtime;
COMMIT;
