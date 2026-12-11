-- Document actual use after operative outcome and sign-out, including interrupted procedures.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.implant_usage_records ADD COLUMN cloud_receipt_id text,ADD COLUMN cloud_request_id uuid,ADD COLUMN cloud_used_at timestamptz,ADD COLUMN cloud_expiry_review boolean;
ALTER TABLE cloud_emr.implant_usage_records ADD FOREIGN KEY(hospital_id,cloud_receipt_id,"implantItemId") REFERENCES cloud_emr.implant_receipts(hospital_id,id,"implantItemId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.implant_usage_records ADD FOREIGN KEY(hospital_id,"theaterCaseId","patientId") REFERENCES cloud_emr.theater_cases(hospital_id,id,"patientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.implant_usage_records ADD CHECK(cloud_receipt_id IS NULL OR (quantity=1 AND cloud_request_id IS NOT NULL AND cloud_used_at IS NOT NULL AND cloud_expiry_review IS NOT NULL AND "lotNumber" IS NOT NULL AND "serialNumber" IS NOT NULL));
CREATE UNIQUE INDEX cloud_implant_used_once ON cloud_emr.implant_usage_records(hospital_id,cloud_receipt_id) WHERE cloud_receipt_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_implant_use_request ON cloud_emr.implant_usage_records(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY implant_usage_read ON cloud_emr.implant_usage_records FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_receipt_id IS NOT NULL AND (cloud_core.implant_admin() IS NOT NULL OR "recordedById"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY implant_usage_insert ON cloud_emr.implant_usage_records FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_receipt_id IS NOT NULL AND "recordedById"=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=implant_usage_records.hospital_id AND c.id=implant_usage_records."theaterCaseId" AND c."patientId"=implant_usage_records."patientId" AND c."surgeonId"=implant_usage_records."recordedById" AND c.status IN ('RECOVERY','COMPLETED')));
CREATE POLICY implant_stock_use ON cloud_emr.implant_stock FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND quantity>0 AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.implant_items i WHERE i.hospital_id=implant_stock.hospital_id AND i.id=implant_stock."implantItemId" AND i.cloud_created)) WITH CHECK(hospital_id=cloud_core.context_hospital() AND quantity>=0 AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY implant_usage_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action='IMPLANT_UNIT_USED' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.record_native_implant_use(p_case text,p_receipt text,p_at timestamptz,p_data jsonb,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; r cloud_emr.implant_receipts%ROWTYPE; uid text:=gen_random_uuid()::text; qty int; n int; expiry_review boolean;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned surgeon required' USING ERRCODE='42501';END IF;
 IF p_req IS NULL OR p_at IS NULL OR NOT isfinite(p_at) OR p_at>clock_timestamp() OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['actualUseConfirmed','size','notes']) OR p_data->'actualUseConfirmed' IS DISTINCT FROM 'true'::jsonb OR NOT cloud_core.rehearsal_text(p_data,'size',128) OR NOT cloud_core.rehearsal_text(p_data,'notes',4000) THEN RAISE EXCEPTION 'Explicit actual use and documentation required' USING ERRCODE='22023';END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc;
 IF c.status NOT IN ('RECOVERY','COMPLETED') OR c."timeOutConfirmedAt" IS NULL OR c."signOutConfirmedAt" IS NULL OR c."operationNoteId" IS NULL OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_outcomes o WHERE o.hospital_id=tenant AND o.case_id=c.id AND o.outcome IN ('PERFORMED','INTERRUPTED')) OR p_at AT TIME ZONE 'UTC' NOT BETWEEN c."timeOutConfirmedAt" AND c."signOutConfirmedAt" THEN RAISE EXCEPTION 'Documented operative interval and outcome required' USING ERRCODE='23505'; END IF;
 SELECT * INTO r FROM cloud_emr.implant_receipts WHERE hospital_id=tenant AND id=p_receipt AND cloud_request_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Received unit not found' USING ERRCODE='P0002';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':implant:'||r."implantItemId",0));
 IF p_at AT TIME ZONE 'UTC'<r."receivedAt" THEN RAISE EXCEPTION 'Use predates receipt' USING ERRCODE='22023';END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.implant_usage_records WHERE hospital_id=tenant AND cloud_receipt_id=r.id) THEN RAISE EXCEPTION 'Unit already used' USING ERRCODE='23505'; END IF;
 expiry_review:=r."expiryDate" IS NULL OR r."expiryDate"::date<(p_at AT TIME ZONE 'Africa/Lagos')::date;
 INSERT INTO cloud_emr.implant_usage_records(hospital_id,id,"implantItemId","theaterCaseId","patientId",quantity,"lotNumber","serialNumber",size,notes,"recordedById",cloud_receipt_id,cloud_request_id,cloud_used_at,cloud_expiry_review) VALUES(tenant,uid,r."implantItemId",c.id,c."patientId",1,r."batchNumber",r.cloud_serial,p_data->>'size',p_data->>'notes',doc,r.id,p_req,p_at,expiry_review);
 UPDATE cloud_emr.implant_stock SET quantity=quantity-1,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND "implantItemId"=r."implantItemId" AND quantity>0 RETURNING quantity INTO qty;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Inventory discrepancy requires reconciliation' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'IMPLANT_UNIT_USED','ImplantUsageRecord',uid);
 RETURN jsonb_build_object('id',uid,'caseId',c.id,'quantityRemaining',qty,'expiryReviewRequired',expiry_review,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.read_native_implant_inventory(p_item text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); item cloud_emr.implant_items%ROWTYPE; stock int; received int; used int; units jsonb;
BEGIN
 IF cloud_core.implant_admin() IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 SELECT * INTO item FROM cloud_emr.implant_items WHERE hospital_id=tenant AND id=p_item AND cloud_created;
 IF NOT FOUND THEN RAISE EXCEPTION 'Implant not found' USING ERRCODE='P0002';END IF;
 SELECT quantity INTO stock FROM cloud_emr.implant_stock WHERE hospital_id=tenant AND "implantItemId"=item.id;
 SELECT count(*) INTO received FROM cloud_emr.implant_receipts WHERE hospital_id=tenant AND "implantItemId"=item.id AND cloud_request_id IS NOT NULL;
 SELECT count(*) INTO used FROM cloud_emr.implant_usage_records WHERE hospital_id=tenant AND "implantItemId"=item.id AND cloud_receipt_id IS NOT NULL;
 SELECT coalesce(jsonb_agg(jsonb_build_object('receiptId',r.id,'lot',r."batchNumber",'serial',r.cloud_serial,'expiry',r."expiryDate",'used',u.id IS NOT NULL) ORDER BY r."receivedAt",r.id),'[]'::jsonb) INTO units FROM cloud_emr.implant_receipts r LEFT JOIN cloud_emr.implant_usage_records u ON u.hospital_id=r.hospital_id AND u.cloud_receipt_id=r.id WHERE r.hospital_id=tenant AND r."implantItemId"=item.id AND r.cloud_request_id IS NOT NULL;
 RETURN jsonb_build_object('id',item.id,'quantity',stock,'received',received,'used',used,'ledgerMatches',stock IS NOT DISTINCT FROM received-used,'lowStock',stock<=item."minimumStock",'units',units);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_native_implant_use(text,text,timestamptz,jsonb,uuid),cloud_emr.read_native_implant_inventory(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_native_implant_use(text,text,timestamptz,jsonb,uuid),cloud_emr.read_native_implant_inventory(text) TO zak_cloud_runtime;
COMMIT;
