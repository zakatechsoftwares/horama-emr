BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.fracture_records ADD UNIQUE(hospital_id,id,"patientId");
CREATE TABLE cloud_emr.cloud_fracture_followups(
 hospital_id uuid NOT NULL,id text NOT NULL,fracture_id text NOT NULL,encounter_id text NOT NULL,patient_id text NOT NULL,actor_id text NOT NULL,request_id uuid NOT NULL,
 healing_status text NOT NULL CHECK(healing_status IN ('NOT_ASSESSED','ONGOING','UNITED','DELAYED_UNION','NONUNION','MALUNION','OTHER')),
 findings text NOT NULL,neurovascular_notes text NOT NULL,plan text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,request_id),UNIQUE(hospital_id,fracture_id,encounter_id),
 FOREIGN KEY(hospital_id,fracture_id,patient_id) REFERENCES cloud_emr.fracture_records(hospital_id,id,"patientId"),
 FOREIGN KEY(hospital_id,encounter_id,patient_id) REFERENCES cloud_emr.encounters(hospital_id,id,"patientId"),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_emr.cloud_fracture_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_fracture_followups FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_fracture_followups FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY fracture_followup_read ON cloud_emr.cloud_fracture_followups FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY fracture_followup_insert ON cloud_emr.cloud_fracture_followups FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY fracture_followup_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action='FRACTURE_FOLLOWUP_RECORDED' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.followup_native_fracture(p_fracture text,p_enc text,p_data jsonb,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); patient text; f cloud_emr.fracture_records%ROWTYPE; fid text:=gen_random_uuid()::text;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF p_req IS NULL OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['healingStatus','findings','neurovascularNotes','plan']) OR coalesce(p_data->>'healingStatus','') NOT IN ('NOT_ASSESSED','ONGOING','UNITED','DELAYED_UNION','NONUNION','MALUNION','OTHER') OR NOT cloud_core.rehearsal_text(p_data,'findings',12000) OR NOT cloud_core.rehearsal_text(p_data,'neurovascularNotes',4000) OR NOT cloud_core.rehearsal_text(p_data,'plan',12000) THEN RAISE EXCEPTION 'Explicit follow-up findings required' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,doc);
 SELECT * INTO f FROM cloud_emr.fracture_records WHERE hospital_id=tenant AND id=p_fracture AND "patientId"=patient AND cloud_request_id IS NOT NULL AND "recordedById"=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Original fracture for assigned patient not found' USING ERRCODE='P0002'; END IF;
 IF f."encounterId"=p_enc OR NOT EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=tenant AND e.id=f."encounterId" AND e.status='LOCKED') THEN RAISE EXCEPTION 'Separate follow-up encounter required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_fracture_followups(hospital_id,id,fracture_id,encounter_id,patient_id,actor_id,request_id,healing_status,findings,neurovascular_notes,plan) VALUES(tenant,fid,f.id,p_enc,patient,doc,p_req,p_data->>'healingStatus',p_data->>'findings',p_data->>'neurovascularNotes',p_data->>'plan');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'FRACTURE_FOLLOWUP_RECORDED','FractureRecord',f.id);
 RETURN jsonb_build_object('id',fid,'fractureId',f.id,'healingStatus',p_data->>'healingStatus');
END $$;
CREATE FUNCTION cloud_emr.read_fracture_followups(p_fracture text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); v jsonb;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Doctor required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.fracture_records WHERE hospital_id=tenant AND id=p_fracture AND cloud_request_id IS NOT NULL AND "recordedById"=doc) THEN RAISE EXCEPTION 'Fracture not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)-'hospital_id' ORDER BY recorded_at,id),'[]'::jsonb) INTO v FROM cloud_emr.cloud_fracture_followups q WHERE hospital_id=tenant AND fracture_id=p_fracture;
 RETURN v;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.followup_native_fracture(text,text,jsonb,uuid),cloud_emr.read_fracture_followups(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.followup_native_fracture(text,text,jsonb,uuid),cloud_emr.read_fracture_followups(text) TO zak_cloud_runtime;
COMMIT;
