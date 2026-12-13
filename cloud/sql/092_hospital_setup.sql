-- 092: hospital administrator self-service setup: price list, wards and beds, nurse ward assignments,
-- theatre rooms, drug catalogue and stock receiving. All writes go through cloud_emr.hospital_setup(), which
-- requires an active hospital administrator (ADMIN/PROPRIETOR with HOSPITAL_ADMIN membership) and records an
-- audit entry. The table policies below apply only while that function runs (transaction-local view flag).
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.setup_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='hospital_setup' AND cloud_core.hmo_admin() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cloud_core.setup_scope(uuid) FROM PUBLIC;
CREATE POLICY setup_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_service_insert ON cloud_emr.services FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id) AND category<>'REGISTRATION');
CREATE POLICY setup_service_update ON cloud_emr.services FOR UPDATE TO zak_cloud_owner USING(cloud_core.setup_scope(hospital_id) AND category<>'REGISTRATION') WITH CHECK(cloud_core.setup_scope(hospital_id) AND category<>'REGISTRATION');
CREATE POLICY setup_ward_read ON cloud_emr.wards FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_ward_insert ON cloud_emr.wards FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_bed_read ON cloud_emr.beds FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_bed_insert ON cloud_emr.beds FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id) AND status='AVAILABLE');
CREATE POLICY setup_room_read ON cloud_emr.theater_rooms FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_room_insert ON cloud_emr.theater_rooms FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_room_update ON cloud_emr.theater_rooms FOR UPDATE TO zak_cloud_owner USING(cloud_core.setup_scope(hospital_id)) WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_drug_read ON cloud_emr.drug_items FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_drug_insert ON cloud_emr.drug_items FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_drug_update ON cloud_emr.drug_items FOR UPDATE TO zak_cloud_owner USING(cloud_core.setup_scope(hospital_id)) WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_stock_read ON cloud_emr.shop_stock FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_stock_insert ON cloud_emr.shop_stock FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_stock_update ON cloud_emr.shop_stock FOR UPDATE TO zak_cloud_owner USING(cloud_core.setup_scope(hospital_id)) WITH CHECK(cloud_core.setup_scope(hospital_id) AND quantity>=0);
CREATE POLICY setup_lot_read ON cloud_emr.cloud_shop_lots FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_lot_insert ON cloud_emr.cloud_shop_lots FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_lot_update ON cloud_emr.cloud_shop_lots FOR UPDATE TO zak_cloud_owner USING(cloud_core.setup_scope(hospital_id)) WITH CHECK(cloud_core.setup_scope(hospital_id) AND quantity>=0);
CREATE POLICY setup_nurse_ward_read ON cloud_core.ward_nurse_assignments FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.setup_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY setup_nurse_ward_insert ON cloud_core.ward_nurse_assignments FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_nurse_ward_delete ON cloud_core.ward_nurse_assignments FOR DELETE TO zak_cloud_owner USING(cloud_core.setup_scope(hospital_id));
CREATE POLICY setup_audit_read ON cloud_emr.audit_logs FOR SELECT TO zak_cloud_owner USING(cloud_core.setup_scope(hospital_id) AND action LIKE 'CLOUD_SETUP_%');
CREATE POLICY setup_audit_insert ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.setup_scope(hospital_id) AND "userId"=cloud_core.hmo_admin() AND action LIKE 'CLOUD_SETUP_%');

CREATE FUNCTION cloud_emr.hospital_setup(task text,d jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();admin text:=cloud_core.hmo_admin();now_utc timestamp:=now() AT TIME ZONE 'UTC';today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
 rid text;nm text;cat text;amt numeric;qty int;n int;out jsonb;
BEGIN
 IF admin IS NULL THEN RAISE EXCEPTION 'Active hospital administrator required' USING ERRCODE='42501';END IF;
 IF d IS NULL OR jsonb_typeof(d)<>'object' THEN d:='{}'::jsonb;END IF;
 PERFORM set_config('zakatech.view','hospital_setup',true);
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:hospital-setup:'||h::text,0));
 IF task<>'list' THEN
  IF req IS NULL THEN RAISE EXCEPTION 'Request key required' USING ERRCODE='22023';END IF;
  IF EXISTS(SELECT 1 FROM cloud_emr.audit_logs WHERE hospital_id=h AND id='setup-'||req::text) THEN PERFORM set_config('zakatech.view','',true);RETURN jsonb_build_object('replayed',true);END IF;
 END IF;
 IF task='list' THEN
  out:=jsonb_build_object(
   'services',(SELECT coalesce(jsonb_agg(jsonb_build_object('serviceId',id,'name',name,'category',category::text,'price',price::text,'active',"isActive") ORDER BY category,name),'[]') FROM cloud_emr.services WHERE hospital_id=h),
   'wards',(SELECT coalesce(jsonb_agg(jsonb_build_object('wardId',w.id,'name',w.name,'description',w.description,
      'beds',(SELECT coalesce(jsonb_agg(jsonb_build_object('bedId',b.id,'bedNo',b."bedNo",'status',b.status::text) ORDER BY b."bedNo"),'[]') FROM cloud_emr.beds b WHERE b.hospital_id=h AND b."wardId"=w.id),
      'nurses',(SELECT coalesce(jsonb_agg(a.staff_id),'[]') FROM cloud_core.ward_nurse_assignments a WHERE a.hospital_id=h AND a.ward_id=w.id)) ORDER BY w.name),'[]') FROM cloud_emr.wards w WHERE w.hospital_id=h),
   'rooms',(SELECT coalesce(jsonb_agg(jsonb_build_object('roomId',id,'name',name,'active',"isActive") ORDER BY name),'[]') FROM cloud_emr.theater_rooms WHERE hospital_id=h),
   'drugs',(SELECT coalesce(jsonb_agg(jsonb_build_object('drugItemId',x.id,'genericName',x."genericName",'brandName',x."brandName",'form',x.form::text,'strength',x.strength,'unit',x.unit,'sellingPrice',x."sellingPrice"::text,'minimumStock',x."minimumStock",'active',x."isActive",
      'stock',coalesce((SELECT s.quantity FROM cloud_emr.shop_stock s WHERE s.hospital_id=h AND s."drugItemId"=x.id),0),
      'nearestExpiry',(SELECT min(l.expiry_date) FROM cloud_emr.cloud_shop_lots l WHERE l.hospital_id=h AND l.drug_id=x.id AND l.quantity>0)) ORDER BY x."genericName",x.strength),'[]') FROM cloud_emr.drug_items x WHERE x.hospital_id=h),
   'staff',(SELECT coalesce(jsonb_agg(jsonb_build_object('staffId',u.id,'firstName',u."firstName",'lastName',u."lastName",'role',u.role::text,'active',u."isActive") ORDER BY u.role,u."lastName",u."firstName"),'[]') FROM cloud_emr.users u WHERE u.hospital_id=h),
   'categories',(SELECT jsonb_agg(e) FROM unnest(enum_range(NULL::cloud_emr."ServiceCategory")) e WHERE e::text<>'REGISTRATION'),
   'forms',(SELECT jsonb_agg(e) FROM unnest(enum_range(NULL::cloud_emr."DrugForm")) e));
 ELSIF task='service.save' THEN
  nm:=trim(coalesce(d->>'name',''));cat:=d->>'category';amt:=(d->>'price')::numeric;
  IF length(nm) NOT BETWEEN 2 AND 200 OR cat IS NULL OR cat='REGISTRATION' OR NOT cat=ANY(enum_range(NULL::cloud_emr."ServiceCategory")::text[]) OR amt IS NULL OR amt<0 OR amt>100000000 OR scale(amt)>2 OR jsonb_typeof(d->'active')<>'boolean' THEN RAISE EXCEPTION 'Invalid service' USING ERRCODE='22023';END IF;
  IF coalesce(d->>'serviceId','')='' THEN
   rid:=gen_random_uuid()::text;
   INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES(h,rid,nm,cat::cloud_emr."ServiceCategory",amt,(d->>'active')::boolean,now_utc);
  ELSE
   rid:=d->>'serviceId';
   UPDATE cloud_emr.services SET name=nm,price=amt,"isActive"=(d->>'active')::boolean,"updatedAt"=now_utc WHERE hospital_id=h AND id=rid AND category=cat::cloud_emr."ServiceCategory" AND category<>'REGISTRATION';
   GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Service not found' USING ERRCODE='P0002';END IF;
  END IF;
  out:=jsonb_build_object('serviceId',rid,'saved',true);
 ELSIF task='ward.create' THEN
  nm:=trim(coalesce(d->>'name',''));
  IF length(nm) NOT BETWEEN 2 AND 120 OR length(coalesce(d->>'description',''))>500 THEN RAISE EXCEPTION 'Invalid ward' USING ERRCODE='22023';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.wards(hospital_id,id,name,description) VALUES(h,rid,nm,nullif(trim(coalesce(d->>'description','')),''));
  out:=jsonb_build_object('wardId',rid,'saved',true);
 ELSIF task='bed.add' THEN
  nm:=trim(coalesce(d->>'bedNo',''));
  IF length(nm) NOT BETWEEN 1 AND 40 OR NOT EXISTS(SELECT 1 FROM cloud_emr.wards WHERE hospital_id=h AND id=d->>'wardId') THEN RAISE EXCEPTION 'Invalid bed' USING ERRCODE='22023';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.beds(hospital_id,id,"wardId","bedNo",status) VALUES(h,rid,d->>'wardId',nm,'AVAILABLE');
  out:=jsonb_build_object('bedId',rid,'saved',true);
 ELSIF task='nurse.assign' THEN
  IF jsonb_typeof(d->'assigned')<>'boolean' OR NOT EXISTS(SELECT 1 FROM cloud_emr.wards WHERE hospital_id=h AND id=d->>'wardId') OR NOT EXISTS(SELECT 1 FROM cloud_emr.users WHERE hospital_id=h AND id=d->>'staffId' AND role='NURSE' AND "isActive") THEN RAISE EXCEPTION 'Active nurse and ward required' USING ERRCODE='22023';END IF;
  IF (d->>'assigned')::boolean THEN INSERT INTO cloud_core.ward_nurse_assignments(hospital_id,staff_id,ward_id) VALUES(h,d->>'staffId',d->>'wardId') ON CONFLICT DO NOTHING;
  ELSE DELETE FROM cloud_core.ward_nurse_assignments WHERE hospital_id=h AND staff_id=d->>'staffId' AND ward_id=d->>'wardId';END IF;
  rid:=(d->>'staffId')||'@'||(d->>'wardId');out:=jsonb_build_object('assigned',(d->>'assigned')::boolean);
 ELSIF task='room.save' THEN
  nm:=trim(coalesce(d->>'name',''));
  IF length(nm) NOT BETWEEN 2 AND 120 OR jsonb_typeof(d->'active')<>'boolean' THEN RAISE EXCEPTION 'Invalid theatre room' USING ERRCODE='22023';END IF;
  IF coalesce(d->>'roomId','')='' THEN rid:=gen_random_uuid()::text;INSERT INTO cloud_emr.theater_rooms(hospital_id,id,name,"isActive") VALUES(h,rid,nm,(d->>'active')::boolean);
  ELSE rid:=d->>'roomId';UPDATE cloud_emr.theater_rooms SET name=nm,"isActive"=(d->>'active')::boolean WHERE hospital_id=h AND id=rid;GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Room not found' USING ERRCODE='P0002';END IF;END IF;
  out:=jsonb_build_object('roomId',rid,'saved',true);
 ELSIF task='drug.save' THEN
  nm:=trim(coalesce(d->>'genericName',''));amt:=nullif(d->>'sellingPrice','')::numeric;qty:=(d->>'minimumStock')::int;
  IF length(nm) NOT BETWEEN 2 AND 200 OR NOT coalesce(d->>'form','')=ANY(enum_range(NULL::cloud_emr."DrugForm")::text[]) OR length(trim(coalesce(d->>'unit',''))) NOT BETWEEN 1 AND 40
   OR length(coalesce(d->>'strength',''))>80 OR length(coalesce(d->>'brandName',''))>200 OR amt IS NULL OR amt<0 OR amt>10000000 OR scale(amt)>2 OR qty IS NULL OR qty<0 OR qty>1000000 OR jsonb_typeof(d->'active')<>'boolean' THEN RAISE EXCEPTION 'Invalid drug' USING ERRCODE='22023';END IF;
  IF coalesce(d->>'drugItemId','')='' THEN
   rid:=gen_random_uuid()::text;
   INSERT INTO cloud_emr.drug_items(hospital_id,id,"genericName","brandName",form,strength,unit,"sellingPrice","minimumStock","isActive","updatedAt")
   VALUES(h,rid,nm,nullif(trim(coalesce(d->>'brandName','')),''),(d->>'form')::cloud_emr."DrugForm",nullif(trim(coalesce(d->>'strength','')),''),trim(d->>'unit'),amt,qty,(d->>'active')::boolean,now_utc);
   INSERT INTO cloud_emr.shop_stock(hospital_id,id,"drugItemId",quantity,"updatedAt") VALUES(h,gen_random_uuid()::text,rid,0,now_utc) ON CONFLICT DO NOTHING;
  ELSE
   rid:=d->>'drugItemId';
   UPDATE cloud_emr.drug_items SET "genericName"=nm,"brandName"=nullif(trim(coalesce(d->>'brandName','')),''),form=(d->>'form')::cloud_emr."DrugForm",strength=nullif(trim(coalesce(d->>'strength','')),''),unit=trim(d->>'unit'),"sellingPrice"=amt,"minimumStock"=qty,"isActive"=(d->>'active')::boolean,"updatedAt"=now_utc WHERE hospital_id=h AND id=rid;
   GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Drug not found' USING ERRCODE='P0002';END IF;
  END IF;
  out:=jsonb_build_object('drugItemId',rid,'saved',true);
 ELSIF task='stock.receive' THEN
  qty:=(d->>'quantity')::int;nm:=trim(coalesce(d->>'batchNumber',''));
  IF qty IS NULL OR qty<1 OR qty>1000000 OR length(nm) NOT BETWEEN 1 AND 128 OR (d->>'expiryDate')::date<=today OR (d->>'expiryDate')::date>today+3650
   OR NOT EXISTS(SELECT 1 FROM cloud_emr.drug_items WHERE hospital_id=h AND id=d->>'drugItemId' AND "isActive") THEN RAISE EXCEPTION 'Invalid stock receipt' USING ERRCODE='22023';END IF;
  INSERT INTO cloud_emr.cloud_shop_lots(hospital_id,id,drug_id,batch_number,expiry_date,quantity) VALUES(h,gen_random_uuid()::text,d->>'drugItemId',nm,(d->>'expiryDate')::date,qty)
   ON CONFLICT(hospital_id,drug_id,batch_number,expiry_date) DO UPDATE SET quantity=cloud_shop_lots.quantity+EXCLUDED.quantity;
  INSERT INTO cloud_emr.shop_stock(hospital_id,id,"drugItemId",quantity,"updatedAt") VALUES(h,gen_random_uuid()::text,d->>'drugItemId',qty,now_utc)
   ON CONFLICT(hospital_id,"drugItemId") DO UPDATE SET quantity=shop_stock.quantity+EXCLUDED.quantity,"updatedAt"=now_utc;
  rid:=d->>'drugItemId';out:=jsonb_build_object('received',qty,'stock',(SELECT quantity FROM cloud_emr.shop_stock WHERE hospital_id=h AND "drugItemId"=rid));
 ELSE
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
 END IF;
 IF task<>'list' THEN
  INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(h,'setup-'||req::text,admin,'CLOUD_SETUP_'||upper(replace(task,'.','_')),'HospitalSetup',rid);
 END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.hospital_setup(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.hospital_setup(text,jsonb,uuid) TO zak_cloud_runtime;
COMMIT;
