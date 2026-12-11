-- Serialized implant receipts and native stock reconciliation. One received device per receipt.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.implant_items ADD COLUMN cloud_created boolean NOT NULL DEFAULT false;
ALTER TABLE cloud_emr.implant_receipts ADD COLUMN cloud_serial text,ADD COLUMN cloud_request_id uuid;
ALTER TABLE cloud_emr.implant_receipts ADD CHECK(cloud_request_id IS NULL OR (quantity=1 AND cloud_serial IS NOT NULL AND length(trim(cloud_serial)) BETWEEN 1 AND 128 AND "batchNumber" IS NOT NULL AND length(trim("batchNumber")) BETWEEN 1 AND 128 AND "receivedById" IS NOT NULL));
ALTER TABLE cloud_emr.implant_receipts ADD UNIQUE(hospital_id,id,"implantItemId");
CREATE UNIQUE INDEX cloud_implant_serial_once ON cloud_emr.implant_receipts(hospital_id,"implantItemId",cloud_serial) WHERE cloud_request_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_implant_receipt_request ON cloud_emr.implant_receipts(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE FUNCTION cloud_core.implant_admin() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$ SELECT cloud_core.hmo_admin() $$;
REVOKE ALL ON FUNCTION cloud_core.implant_admin() FROM PUBLIC;
CREATE POLICY implant_item_read ON cloud_emr.implant_items FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_created AND (cloud_core.implant_admin() IS NOT NULL OR cloud_core.clinical_actor('DOCTOR') IS NOT NULL));
CREATE POLICY implant_item_insert ON cloud_emr.implant_items FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_created AND cloud_core.implant_admin() IS NOT NULL);
CREATE POLICY implant_stock_read ON cloud_emr.implant_stock FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.implant_admin() IS NOT NULL OR cloud_core.clinical_actor('DOCTOR') IS NOT NULL) AND EXISTS(SELECT 1 FROM cloud_emr.implant_items i WHERE i.hospital_id=implant_stock.hospital_id AND i.id=implant_stock."implantItemId" AND i.cloud_created));
CREATE POLICY implant_stock_insert ON cloud_emr.implant_stock FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND quantity=0 AND cloud_core.implant_admin() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.implant_items i WHERE i.hospital_id=implant_stock.hospital_id AND i.id=implant_stock."implantItemId" AND i.cloud_created));
CREATE POLICY implant_stock_receive ON cloud_emr.implant_stock FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.implant_admin() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.implant_items i WHERE i.hospital_id=implant_stock.hospital_id AND i.id=implant_stock."implantItemId" AND i.cloud_created)) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.implant_admin() IS NOT NULL AND quantity>=0);
CREATE POLICY implant_receipt_read ON cloud_emr.implant_receipts FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND (cloud_core.implant_admin() IS NOT NULL OR cloud_core.clinical_actor('DOCTOR') IS NOT NULL));
CREATE POLICY implant_receipt_insert ON cloud_emr.implant_receipts FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "receivedById"=cloud_core.implant_admin() AND cloud_request_id IS NOT NULL AND quantity=1);
CREATE POLICY implant_inventory_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.implant_admin() AND action IN ('IMPLANT_ITEM_CREATED','IMPLANT_UNIT_RECEIVED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.create_native_implant(p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.implant_admin(); iid text:=gen_random_uuid()::text; minimum int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF NOT cloud_core.rehearsal_keys(p_data,ARRAY['sku','name','category','manufacturer','unit','minimumStock']) OR coalesce(p_data->>'sku','') !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$' OR EXISTS(SELECT 1 FROM unnest(ARRAY['name','category','manufacturer','unit']) k WHERE NOT cloud_core.rehearsal_text(p_data,k,200)) OR jsonb_typeof(p_data->'minimumStock') IS DISTINCT FROM 'number' OR coalesce(p_data->>'minimumStock','') !~ '^[0-9]{1,5}$' THEN RAISE EXCEPTION 'Explicit implant catalog fields required' USING ERRCODE='22023';END IF;
 minimum:=(p_data->>'minimumStock')::int;
 INSERT INTO cloud_emr.implant_items(hospital_id,id,sku,name,category,manufacturer,unit,"minimumStock","updatedAt",cloud_created) VALUES(tenant,iid,p_data->>'sku',p_data->>'name',p_data->>'category',p_data->>'manufacturer',p_data->>'unit',minimum,now() AT TIME ZONE 'UTC',true);
 INSERT INTO cloud_emr.implant_stock(hospital_id,id,"implantItemId",quantity,"updatedAt") VALUES(tenant,gen_random_uuid()::text,iid,0,now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'IMPLANT_ITEM_CREATED','ImplantItem',iid);
 RETURN jsonb_build_object('id',iid,'quantity',0);
END $$;
CREATE FUNCTION cloud_emr.receive_native_implant(p_item text,p_data jsonb,p_expiry date,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.implant_admin(); rid text:=gen_random_uuid()::text; n int; qty int; cost numeric;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
 IF p_req IS NULL OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['lot','serial','supplier','notes','unitCost']) OR EXISTS(SELECT 1 FROM unnest(ARRAY['lot','serial','supplier']) k WHERE NOT cloud_core.rehearsal_text(p_data,k,128)) OR NOT cloud_core.rehearsal_text(p_data,'notes',4000) OR (p_expiry IS NOT NULL AND p_expiry<(now() AT TIME ZONE 'Africa/Lagos')::date) THEN RAISE EXCEPTION 'Explicit serial, lot and receipt evidence required' USING ERRCODE='22023'; END IF;
 IF p_data->'unitCost'<>'null'::jsonb THEN
  IF jsonb_typeof(p_data->'unitCost') IS DISTINCT FROM 'string' OR coalesce(p_data->>'unitCost','') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' THEN RAISE EXCEPTION 'Exact decimal cost required' USING ERRCODE='22023';END IF;
  cost:=(p_data->>'unitCost')::numeric;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':implant:'||p_item,0));
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.implant_items WHERE hospital_id=tenant AND id=p_item AND cloud_created AND "isActive") THEN RAISE EXCEPTION 'Active implant item not found' USING ERRCODE='P0002';END IF;
 INSERT INTO cloud_emr.implant_receipts(hospital_id,id,"implantItemId",quantity,"batchNumber","expiryDate","unitCost",supplier,"receivedById",notes,cloud_serial,cloud_request_id) VALUES(tenant,rid,p_item,1,trim(p_data->>'lot'),p_expiry::timestamp,cost,p_data->>'supplier',actor,p_data->>'notes',trim(p_data->>'serial'),p_req);
 UPDATE cloud_emr.implant_stock SET quantity=quantity+1,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND "implantItemId"=p_item RETURNING quantity INTO qty;
 GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Stock record missing' USING ERRCODE='23505';END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'IMPLANT_UNIT_RECEIVED','ImplantReceipt',rid);
 RETURN jsonb_build_object('id',rid,'quantity',qty);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.create_native_implant(jsonb),cloud_emr.receive_native_implant(text,jsonb,date,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.create_native_implant(jsonb),cloud_emr.receive_native_implant(text,jsonb,date,uuid) TO zak_cloud_runtime;
COMMIT;
