-- Isolated actual-schema draft orders; no release to lab/pharmacy or billing.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.investigations ADD FOREIGN KEY(hospital_id,"encounterId","patientId") REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE cloud_emr.prescriptions ADD FOREIGN KEY(hospital_id,"encounterId","patientId") REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE RESTRICT ON UPDATE RESTRICT;
-- Request identifiers distinguish retries from intentional repeat orders.
ALTER TABLE cloud_emr.investigations ADD COLUMN cloud_request_id uuid;
ALTER TABLE cloud_emr.prescriptions ADD COLUMN cloud_request_id uuid;
CREATE UNIQUE INDEX cloud_inv_request ON cloud_emr.investigations(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_rx_request ON cloud_emr.prescriptions(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY order_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND category IN ('LABORATORY','INVESTIGATION') AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY order_drug_read ON cloud_emr.drug_items FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY order_investigation_read ON cloud_emr.investigations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "orderedById"=cloud_core.clinical_actor('DOCTOR') AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE e.hospital_id=investigations.hospital_id AND e.id=investigations."encounterId" AND e."patientId"=investigations."patientId" AND e."doctorId"=investigations."orderedById" AND e."doctorId"=cloud_core.clinical_actor('DOCTOR') AND e.status='DRAFT' AND v.status='WITH_DOCTOR' AND v."doctorId"=e."doctorId"));
CREATE POLICY order_investigation_insert ON cloud_emr.investigations FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "orderedById"=cloud_core.clinical_actor('DOCTOR') AND status='PENDING' AND NOT "committedEarly" AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE e.hospital_id=investigations.hospital_id AND e.id=investigations."encounterId" AND e."patientId"=investigations."patientId" AND e."doctorId"=investigations."orderedById" AND e."doctorId"=cloud_core.clinical_actor('DOCTOR') AND e.status='DRAFT' AND v.status='WITH_DOCTOR' AND v."doctorId"=e."doctorId") AND EXISTS(SELECT 1 FROM cloud_emr.services s WHERE s.hospital_id=investigations.hospital_id AND s.id=investigations."serviceId" AND s."isActive" AND s.category IN ('LABORATORY','INVESTIGATION')));
CREATE POLICY order_prescription_read ON cloud_emr.prescriptions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE e.hospital_id=prescriptions.hospital_id AND e.id=prescriptions."encounterId" AND e."patientId"=prescriptions."patientId" AND e."doctorId"=prescriptions."doctorId" AND e."doctorId"=cloud_core.clinical_actor('DOCTOR') AND e.status='DRAFT' AND v.status='WITH_DOCTOR' AND v."doctorId"=e."doctorId"));
CREATE POLICY order_prescription_insert ON cloud_emr.prescriptions FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='PENDING' AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE e.hospital_id=prescriptions.hospital_id AND e.id=prescriptions."encounterId" AND e."patientId"=prescriptions."patientId" AND e."doctorId"=prescriptions."doctorId" AND e."doctorId"=cloud_core.clinical_actor('DOCTOR') AND e.status='DRAFT' AND v.status='WITH_DOCTOR' AND v."doctorId"=e."doctorId"));
CREATE POLICY order_line_read ON cloud_emr.prescription_lines FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.prescriptions p WHERE p.hospital_id=prescription_lines.hospital_id AND p.id=prescription_lines."prescriptionId"));
CREATE POLICY order_line_insert ON cloud_emr.prescription_lines FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='PENDING' AND "dispensedQty"=0 AND quantity>0 AND "drugItemId" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.prescriptions p WHERE p.hospital_id=prescription_lines.hospital_id AND p.id=prescription_lines."prescriptionId" AND p.status='PENDING') AND EXISTS(SELECT 1 FROM cloud_emr.drug_items d WHERE d.hospital_id=prescription_lines.hospital_id AND d.id=prescription_lines."drugItemId" AND d."isActive" AND NOT d."requiresLoadingDose"));
CREATE POLICY order_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('INVESTIGATION_DRAFT_ORDERED','PRESCRIPTION_DRAFT_ORDERED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
-- Private helper. Never callable directly by tenant runtime.
CREATE FUNCTION cloud_emr.order_patient(p_encounter text,p_actor text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE patient text;
BEGIN
 IF p_encounter IS NULL OR length(p_encounter)>128 THEN RAISE EXCEPTION 'Invalid encounter' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(cloud_core.context_hospital()::text||':order-encounter:'||p_encounter,0));
 SELECT e."patientId" INTO patient FROM cloud_emr.encounters e JOIN cloud_emr.visits v ON v.hospital_id=e.hospital_id AND v.id=e."visitId" WHERE e.hospital_id=cloud_core.context_hospital() AND e.id=p_encounter AND e."doctorId"=p_actor AND e.status='DRAFT' AND v.status='WITH_DOCTOR' AND v."doctorId"=p_actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Editable consultation not found' USING ERRCODE='P0002'; END IF;
 RETURN patient;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.order_patient(text,text) FROM PUBLIC;
CREATE FUNCTION cloud_emr.draft_lab_order(p_encounter text,p_service text,p_urgency text,p_details text,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; patient text; oid text:=gen_random_uuid()::text;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_service IS NULL OR length(p_service)>128 OR p_urgency IS NULL OR p_urgency NOT IN ('ROUTINE','URGENT','STAT') OR p_details IS NULL OR length(p_details)>4000 OR p_request IS NULL THEN RAISE EXCEPTION 'Invalid order' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_encounter,actor);
 PERFORM 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND "isActive" AND category IN ('LABORATORY','INVESTIGATION');
 IF NOT FOUND THEN RAISE EXCEPTION 'Active laboratory service required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.investigations(hospital_id,id,"encounterId","patientId","serviceId","orderedById",urgency,"clinicalDetails","updatedAt",cloud_request_id)
 VALUES(tenant,oid,p_encounter,patient,p_service,actor,p_urgency,p_details,now() AT TIME ZONE 'UTC',p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'INVESTIGATION_DRAFT_ORDERED','Investigation',oid);
 RETURN jsonb_build_object('id',oid,'encounterId',p_encounter,'status','PENDING','released',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.draft_lab_order(text,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.draft_lab_order(text,text,text,text,uuid) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.draft_prescription(p_encounter text,p_lines jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; patient text; rid text:=gen_random_uuid()::text; line jsonb; drug text; label text; quantity_value int;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid prescription' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid prescription size' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_encounter,actor);
 INSERT INTO cloud_emr.prescriptions(hospital_id,id,"encounterId","patientId","doctorId","updatedAt",cloud_request_id)
 VALUES(tenant,rid,p_encounter,patient,actor,now() AT TIME ZONE 'UTC',p_request);
 FOR line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
  IF jsonb_typeof(line) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid line' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(line) k WHERE k NOT IN ('drugItemId','dose','frequency','duration','route','quantity')) OR EXISTS(SELECT 1 FROM unnest(ARRAY['drugItemId','dose','frequency','duration','route']) k WHERE jsonb_typeof(line->k) IS DISTINCT FROM 'string' OR length(trim(line->>k)) NOT BETWEEN 1 AND 128) OR jsonb_typeof(line->'quantity') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid prescription field' USING ERRCODE='22023'; END IF;
  IF (line->>'quantity')::numeric NOT BETWEEN 1 AND 100000 OR (line->>'quantity')::numeric<>trunc((line->>'quantity')::numeric) THEN RAISE EXCEPTION 'Invalid quantity' USING ERRCODE='22023'; END IF;
  quantity_value:=(line->>'quantity')::numeric::int;
  drug:=line->>'drugItemId';
  SELECT concat_ws(' ', "genericName",strength) INTO label FROM cloud_emr.drug_items WHERE hospital_id=tenant AND id=drug AND "isActive" AND NOT "requiresLoadingDose";
  IF NOT FOUND THEN RAISE EXCEPTION 'Eligible active drug required' USING ERRCODE='22023'; END IF;
  INSERT INTO cloud_emr.prescription_lines(hospital_id,id,"prescriptionId","drugItemId","drugName",dose,frequency,duration,quantity,route)
  VALUES(tenant,gen_random_uuid()::text,rid,drug,label,line->>'dose',line->>'frequency',line->>'duration',quantity_value,line->>'route');
 END LOOP;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'PRESCRIPTION_DRAFT_ORDERED','Prescription',rid);
 RETURN jsonb_build_object('id',rid,'encounterId',p_encounter,'status','PENDING','lineCount',jsonb_array_length(p_lines),'released',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.draft_prescription(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.draft_prescription(text,jsonb,uuid) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_draft_orders(p_encounter text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; patient text; lab jsonb; rx jsonb;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 patient:=cloud_emr.order_patient(p_encounter,actor);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',i.id,'serviceId',i."serviceId",'urgency',i.urgency,'clinicalDetails',i."clinicalDetails",'status',i.status)),'[]'::jsonb) INTO lab FROM cloud_emr.investigations i WHERE i.hospital_id=tenant AND i."encounterId"=p_encounter;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'status',p.status,'lines',(SELECT coalesce(jsonb_agg(jsonb_build_object('drugItemId',l."drugItemId",'drugName',l."drugName",'dose',l.dose,'frequency',l.frequency,'duration',l.duration,'quantity',l.quantity,'route',l.route)),'[]'::jsonb) FROM cloud_emr.prescription_lines l WHERE l.hospital_id=p.hospital_id AND l."prescriptionId"=p.id))),'[]'::jsonb) INTO rx FROM cloud_emr.prescriptions p WHERE p.hospital_id=tenant AND p."encounterId"=p_encounter;
 RETURN jsonb_build_object('investigations',lab,'prescriptions',rx,'released',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_draft_orders(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_draft_orders(text) TO zak_cloud_runtime;
COMMIT;
