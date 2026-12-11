-- Native fracture and orthopaedic assessment documentation, outpatient candidate only.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.fracture_records ADD COLUMN cloud_request_id uuid,ADD COLUMN cloud_laterality text,ADD COLUMN cloud_neurovascular_notes text;
ALTER TABLE cloud_emr.fracture_records ADD CHECK(cloud_request_id IS NULL OR ("encounterId" IS NOT NULL AND "admissionId" IS NULL AND "investigationId" IS NULL AND cloud_laterality IS NOT NULL AND cloud_laterality IN ('LEFT','RIGHT','BILATERAL','MIDLINE','NOT_APPLICABLE') AND cloud_neurovascular_notes IS NOT NULL AND length(trim(cloud_neurovascular_notes)) BETWEEN 1 AND 4000));
ALTER TABLE cloud_emr.fracture_records ADD FOREIGN KEY(hospital_id,"encounterId","patientId") REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_fracture_request_once ON cloud_emr.fracture_records(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
ALTER TABLE cloud_emr.ortho_assessments ADD COLUMN cloud_request_id uuid;
CREATE UNIQUE INDEX cloud_ortho_request_once ON cloud_emr.ortho_assessments(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY fracture_native_read ON cloud_emr.fracture_records FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=fracture_records.hospital_id AND e.id=fracture_records."encounterId" AND e."patientId"=fracture_records."patientId" AND e."doctorId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY fracture_native_insert ON cloud_emr.fracture_records FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=fracture_records.hospital_id AND e.id=fracture_records."encounterId" AND e."patientId"=fracture_records."patientId" AND e."doctorId"=fracture_records."recordedById" AND e.status='DRAFT' AND e.type='OUTPATIENT'));
CREATE POLICY ortho_native_read ON cloud_emr.ortho_assessments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=ortho_assessments.hospital_id AND e.id=ortho_assessments."encounterId" AND e."doctorId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY ortho_native_insert ON cloud_emr.ortho_assessments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=ortho_assessments.hospital_id AND e.id=ortho_assessments."encounterId" AND e."doctorId"=ortho_assessments."recordedById" AND e.status='DRAFT' AND e.type='OUTPATIENT'));
CREATE POLICY ortho_native_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('FRACTURE_CHARTED','ORTHO_ASSESSMENT_RECORDED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.chart_native_fracture(p_enc text,p_data jsonb,p_injury timestamptz,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); patient text; fid text:=gen_random_uuid()::text;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_injury IS NULL OR NOT isfinite(p_injury) OR p_injury>clock_timestamp() OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['anatomicalSite','laterality','fractureType','isOpen','isDisplaced','mechanism','managementType','treatmentPlan','neurovascularNotes']) OR NOT cloud_core.rehearsal_text(p_data,'anatomicalSite',250) OR NOT cloud_core.rehearsal_text(p_data,'fractureType',250) OR NOT cloud_core.rehearsal_text(p_data,'mechanism',2000) OR NOT cloud_core.rehearsal_text(p_data,'treatmentPlan',12000) OR NOT cloud_core.rehearsal_text(p_data,'neurovascularNotes',4000) OR coalesce(p_data->>'laterality','') NOT IN ('LEFT','RIGHT','BILATERAL','MIDLINE','NOT_APPLICABLE') OR coalesce(p_data->>'managementType','') NOT IN ('CONSERVATIVE','SURGICAL') OR jsonb_typeof(p_data->'isOpen') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_data->'isDisplaced') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Explicit injury, side, classification, neurovascular findings and plan required' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,doc);
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND type='OUTPATIENT' AND status='DRAFT') THEN RAISE EXCEPTION 'Editable outpatient consultation required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.fracture_records(hospital_id,id,"patientId","encounterId","anatomicalSite","fractureType","isOpen","isDisplaced","mechanismOfInjury","injuryDateTime","managementType","treatmentPlan","recordedById","updatedAt",cloud_request_id,cloud_laterality,cloud_neurovascular_notes)
 VALUES(tenant,fid,patient,p_enc,p_data->>'anatomicalSite',p_data->>'fractureType',(p_data->>'isOpen')::boolean,(p_data->>'isDisplaced')::boolean,p_data->>'mechanism',p_injury AT TIME ZONE 'UTC',(p_data->>'managementType')::cloud_emr."FractureManagementType",p_data->>'treatmentPlan',doc,now() AT TIME ZONE 'UTC',p_request,p_data->>'laterality',p_data->>'neurovascularNotes');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'FRACTURE_CHARTED','FractureRecord',fid);
 RETURN jsonb_build_object('id',fid,'encounterId',p_enc,'patientId',patient,'laterality',p_data->>'laterality','clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.record_native_ortho_assessment(p_enc text,p_data jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); patient text; aid text:=gen_random_uuid()::text; item jsonb; rom jsonb;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['rangeOfMotion','gait','stability','specialTests','findings']) OR NOT cloud_core.rehearsal_text(p_data,'gait',4000) OR NOT cloud_core.rehearsal_text(p_data,'stability',4000) OR NOT cloud_core.rehearsal_text(p_data,'specialTests',4000) OR NOT cloud_core.rehearsal_text(p_data,'findings',12000) OR jsonb_typeof(p_data->'rangeOfMotion') IS DISTINCT FROM 'array' OR octet_length(p_data::text)>50000 THEN RAISE EXCEPTION 'Explicit structured assessment required' USING ERRCODE='22023'; END IF;
 rom:=p_data->'rangeOfMotion';
 IF jsonb_array_length(rom)>50 THEN RAISE EXCEPTION 'Too many ROM entries' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(rom) LOOP
  IF NOT cloud_core.rehearsal_keys(item,ARRAY['joint','side','movement','degrees','method']) OR NOT cloud_core.rehearsal_text(item,'joint',128) OR NOT cloud_core.rehearsal_text(item,'movement',128) OR coalesce(item->>'side','') NOT IN ('LEFT','RIGHT','MIDLINE','NOT_APPLICABLE') OR coalesce(item->>'method','') NOT IN ('ACTIVE','PASSIVE') OR jsonb_typeof(item->'degrees') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Each ROM entry needs joint, side, movement, degrees and method' USING ERRCODE='22023'; END IF;
  IF (item->>'degrees')::numeric NOT BETWEEN -360 AND 360 THEN RAISE EXCEPTION 'ROM outside storage bounds' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM (SELECT DISTINCT lower(trim(v->>'joint')),v->>'side',lower(trim(v->>'movement')),v->>'method' FROM jsonb_array_elements(rom) v) q)<>jsonb_array_length(rom) THEN RAISE EXCEPTION 'Duplicate ROM measurement' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,doc);
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND type='OUTPATIENT' AND status='DRAFT') THEN RAISE EXCEPTION 'Editable outpatient consultation required' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.ortho_assessments WHERE hospital_id=tenant AND "encounterId"=p_enc) THEN RAISE EXCEPTION 'Assessment already recorded; do not overwrite' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.ortho_assessments(hospital_id,id,"encounterId","recordedById","rangeOfMotionData","gaitDescription","jointStabilityFindings","specialTestsPerformed","findingsNotes",cloud_request_id) VALUES(tenant,aid,p_enc,doc,rom,p_data->>'gait',p_data->>'stability',p_data->>'specialTests',p_data->>'findings',p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'ORTHO_ASSESSMENT_RECORDED','OrthoAssessment',aid);
 RETURN jsonb_build_object('id',aid,'encounterId',p_enc,'measurementCount',jsonb_array_length(rom),'clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.read_native_ortho(p_enc text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); fractures jsonb; assessment jsonb;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND "doctorId"=doc AND type='OUTPATIENT') THEN RAISE EXCEPTION 'Assigned encounter not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)-'hospital_id' ORDER BY q."injuryDateTime",q.id),'[]'::jsonb) INTO fractures FROM cloud_emr.fracture_records q WHERE hospital_id=tenant AND "encounterId"=p_enc AND cloud_request_id IS NOT NULL;
 SELECT to_jsonb(q)-'hospital_id' INTO assessment FROM cloud_emr.ortho_assessments q WHERE hospital_id=tenant AND "encounterId"=p_enc AND cloud_request_id IS NOT NULL;
 RETURN jsonb_build_object('encounterId',p_enc,'fractures',fractures,'assessment',assessment);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.chart_native_fracture(text,jsonb,timestamptz,uuid),cloud_emr.record_native_ortho_assessment(text,jsonb,uuid),cloud_emr.read_native_ortho(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.chart_native_fracture(text,jsonb,timestamptz,uuid),cloud_emr.record_native_ortho_assessment(text,jsonb,uuid),cloud_emr.read_native_ortho(text) TO zak_cloud_runtime;
COMMIT;
