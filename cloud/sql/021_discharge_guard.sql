BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE OR REPLACE FUNCTION cloud_emr.prescribe_inpatient(p_encounter text,p_lines jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; patient text; rid text:=gen_random_uuid()::text; line jsonb; drug text; label text; quantity_value int; price numeric; total numeric:=0; line_id text; invoice_id text:=gen_random_uuid()::text; admission_id text;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid prescription' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid prescription size' USING ERRCODE='22023'; END IF;
 SELECT "admissionId" INTO admission_id FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_encounter AND "doctorId"=actor AND type='INPATIENT' AND status='LOCKED' AND cloud_round_request_id IS NOT NULL;
 IF admission_id IS NULL THEN RAISE EXCEPTION 'Assigned ward round not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||admission_id,0));
 SELECT a."patientId" INTO patient FROM cloud_emr.admissions a JOIN cloud_emr.encounters e ON e.hospital_id=a.hospital_id AND e."admissionId"=a.id AND e."patientId"=a."patientId" WHERE a.hospital_id=tenant AND a.id=admission_id AND a.status='ACTIVE' AND a."admittedById"=actor AND a.cloud_discharge_requested_at IS NULL AND e.id=p_encounter AND e."doctorId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active assigned admission not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM cloud_emr.patients WHERE hospital_id=tenant AND id=patient AND "paymentType"='OUT_OF_POCKET';
 IF NOT FOUND THEN RAISE EXCEPTION 'Candidate supports out-of-pocket accounting only' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.prescriptions WHERE hospital_id=tenant AND "encounterId"=p_encounter) THEN RAISE EXCEPTION 'Ward round already prescribed' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.prescriptions(hospital_id,id,"encounterId","patientId","doctorId","updatedAt",cloud_request_id)
 VALUES(tenant,rid,p_encounter,patient,actor,now() AT TIME ZONE 'UTC',p_request);
 FOR line IN SELECT value FROM jsonb_array_elements(p_lines) LOOP
  IF jsonb_typeof(line) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid line' USING ERRCODE='22023'; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(line) k WHERE k NOT IN ('drugItemId','dose','frequency','duration','route','quantity')) OR EXISTS(SELECT 1 FROM unnest(ARRAY['drugItemId','dose','frequency','duration','route']) k WHERE jsonb_typeof(line->k) IS DISTINCT FROM 'string' OR length(trim(line->>k)) NOT BETWEEN 1 AND 128) OR jsonb_typeof(line->'quantity') IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'Invalid prescription field' USING ERRCODE='22023'; END IF;
  IF (line->>'quantity')::numeric NOT BETWEEN 1 AND 100000 OR (line->>'quantity')::numeric<>trunc((line->>'quantity')::numeric) THEN RAISE EXCEPTION 'Invalid quantity' USING ERRCODE='22023'; END IF;
  quantity_value:=(line->>'quantity')::numeric::int;
  drug:=line->>'drugItemId';
  SELECT concat_ws(' ', "genericName",strength),"sellingPrice" INTO label,price FROM cloud_emr.drug_items WHERE hospital_id=tenant AND id=drug AND "isActive" AND NOT "requiresLoadingDose";
  IF NOT FOUND OR price IS NULL OR price<0 THEN RAISE EXCEPTION 'Eligible priced drug required' USING ERRCODE='22023'; END IF;
  total:=total+price*quantity_value;
  IF total>9999999999.99 THEN RAISE EXCEPTION 'Invalid total' USING ERRCODE='22023'; END IF;
  INSERT INTO cloud_emr.prescription_lines(hospital_id,id,"prescriptionId","drugItemId","drugName",dose,frequency,duration,quantity,route)
  VALUES(tenant,gen_random_uuid()::text,rid,drug,label,line->>'dose',line->>'frequency',line->>'duration',quantity_value,line->>'route');
 END LOOP;
 -- This is an accrued charge, not payment clearance. Supply remains available.
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","encounterId",status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt")
 VALUES(tenant,invoice_id,'ZC-IP-'||invoice_id,patient,p_encounter,'ISSUED','OUT_OF_POCKET',total,total,total,'CLOUD_INPATIENT_MEDICATION',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","drugItemId",description,quantity,"unitPrice","totalPrice","approvalStatus",cloud_prescription_line_id)
 SELECT tenant,gen_random_uuid()::text,invoice_id,l."drugItemId",l."drugName",l.quantity,d."sellingPrice",l.quantity*d."sellingPrice",'APPROVED',l.id FROM cloud_emr.prescription_lines l JOIN cloud_emr.drug_items d ON d.hospital_id=l.hospital_id AND d.id=l."drugItemId" WHERE l.hospital_id=tenant AND l."prescriptionId"=rid;
 IF (SELECT coalesce(sum("totalPrice"),0) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=invoice_id)<>total THEN RAISE EXCEPTION 'Catalog price changed, retry' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'INPATIENT_PRESCRIBED','Prescription',rid);
 RETURN jsonb_build_object('id',rid,'encounterId',p_encounter,'status','PENDING','lineCount',jsonb_array_length(p_lines),'released',true,'invoiceId',invoice_id,'amount',total::numeric(12,2)::text);
END $$;

CREATE FUNCTION cloud_emr.read_discharge_summary(p_admission text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE result jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('admissionId',id,'patientId',"patientId",'status',status,'finalDiagnosis',"finalDiagnosis",'dischargeSummary',"dischargeSummary",'dischargeDate',"dischargeDate",'requestedAt',cloud_discharge_requested_at,'requestedBy',cloud_discharge_requested_by,'checkedOutBy',cloud_checked_out_by) INTO result FROM cloud_emr.admissions WHERE hospital_id=cloud_core.context_hospital() AND id=p_admission AND cloud_discharge_requested_at IS NOT NULL AND ("admittedById"=cloud_core.clinical_actor('DOCTOR') OR cloud_core.assigned_ward("wardId"));
 IF NOT FOUND THEN RAISE EXCEPTION 'Discharge summary not found' USING ERRCODE='P0002'; END IF;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_discharge_summary(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_discharge_summary(text) TO zak_cloud_runtime;
COMMIT;
