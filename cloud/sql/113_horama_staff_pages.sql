BEGIN;
CREATE FUNCTION pg_temp.patch_horama(fn regprocedure, old_text text, new_text text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE definition text:=pg_get_functiondef(fn);
BEGIN
 IF (length(definition)-length(replace(definition,old_text,'')))/length(old_text)<>1 THEN
  RAISE EXCEPTION 'Unexpected definition for %',fn;
 END IF;
 EXECUTE replace(definition,old_text,new_text);
END;
$$;
SET LOCAL ROLE zak_cloud_owner;
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)', $x$'serviceId',id,'name',name,'category',category::text,'price',price::text,'active',"isActive"$x$, $x$'serviceId',id,'name',name,'category',category::text,'price',price::text,'active',"isActive",'code',code,'description',description$x$);
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)', $x$THEN RAISE EXCEPTION 'Invalid service' USING ERRCODE='22023';END IF;$x$, $x$OR length(coalesce(d->>'code',''))>80 OR length(coalesce(d->>'description',''))>1000 THEN RAISE EXCEPTION 'Invalid service' USING ERRCODE='22023';END IF;$x$);
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)', $x$INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt") VALUES(h,rid,nm,cat::cloud_emr."ServiceCategory",amt,(d->>'active')::boolean,now_utc)$x$, $x$INSERT INTO cloud_emr.services(hospital_id,id,name,category,price,"isActive","updatedAt",code,description) VALUES(h,rid,nm,cat::cloud_emr."ServiceCategory",amt,(d->>'active')::boolean,now_utc,nullif(trim(d->>'code'),''),nullif(trim(d->>'description'),''))$x$);
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)', $x$UPDATE cloud_emr.services SET name=nm,price=amt,"isActive"=(d->>'active')::boolean,"updatedAt"=now_utc$x$, $x$UPDATE cloud_emr.services SET name=nm,price=amt,"isActive"=(d->>'active')::boolean,"updatedAt"=now_utc,code=CASE WHEN d?'code' THEN nullif(trim(d->>'code'),'') ELSE code END,description=CASE WHEN d?'description' THEN nullif(trim(d->>'description'),'') ELSE description END$x$);
SELECT pg_temp.patch_horama('cloud_emr.staff_office(text,jsonb,uuid)', $x$s."firstName"||' '||s."lastName" AS "submittedBy",n."submittedById"=me AS mine,$x$, $x$s."firstName"||' '||s."lastName" AS "submittedBy",n."submittedById"=me AS mine,n."submittedById",n."takenOverById",
   jsonb_build_object('firstName',s."firstName",'lastName',s."lastName",'role',s.role) AS "submittedByStaff",
   CASE WHEN o.id IS NOT NULL THEN jsonb_build_object('firstName',o."firstName",'lastName',o."lastName",'role',o.role) END AS "takenOverByStaff",$x$);
CREATE FUNCTION cloud_emr.horama_incidents(p_id uuid,p_own boolean) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); me text:=cloud_core.any_staff(); result jsonb;
BEGIN
 IF me IS NULL OR (p_own IS DISTINCT FROM true AND cloud_core.staff_actor(ARRAY['ADMIN','PROPRIETOR']) IS NULL) THEN
  RAISE EXCEPTION 'Incident management access required' USING ERRCODE='42501';
 END IF;
 -- Keep the existing incident RLS context and enable names for this admin projection only.
 PERFORM set_config('zakatech.horama_incident_staff','on',true);
 PERFORM set_config('zakatech.view','operations',true);
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',c.id,'title',c.title,'department',c.department,'description',c.description,
   'severity',c.severity,'status',c.status,'createdAt',c.created_at,'reportedById',c.reporter,
   'reportedBy',jsonb_build_object('firstName',u."firstName",'lastName',u."lastName",'role',u.role),
   'responses',(SELECT coalesce(jsonb_agg(jsonb_build_object(
     'id',e.request_id,'response',e.note,'createdAt',e.created_at,'respondedById',e.actor,
     'respondedBy',jsonb_build_object('firstName',a."firstName",'lastName',a."lastName",'role',a.role)
   ) ORDER BY e.created_at),'[]') FROM cloud_emr.operations_events e
   LEFT JOIN cloud_emr.users a ON a.hospital_id=e.hospital_id AND a.id=e.actor
   WHERE e.hospital_id=h AND e.case_id=c.id AND e.task='incident.respond')
  ) ORDER BY c.created_at DESC,c.id),'[]') INTO result
 FROM (SELECT * FROM cloud_emr.operations_cases WHERE hospital_id=h AND kind='incident'
  AND (p_id IS NULL OR id=p_id) AND (p_own IS DISTINCT FROM true OR reporter=me) ORDER BY created_at DESC,id LIMIT 100)c
 LEFT JOIN cloud_emr.users u ON u.hospital_id=c.hospital_id AND u.id=c.reporter;
 PERFORM set_config('zakatech.view','',true);
 PERFORM set_config('zakatech.horama_incident_staff','off',true);
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION cloud_emr.horama_incidents(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_incidents(uuid,boolean) TO zak_cloud_runtime;

CREATE POLICY horama_ward_names ON cloud_emr.wards FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='horama_ward_names');
CREATE FUNCTION cloud_emr.horama_ward_names() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); result jsonb;
BEGIN
 IF cloud_core.any_staff() IS NULL THEN RAISE EXCEPTION 'Hospital staff access required' USING ERRCODE='42501'; END IF;
 PERFORM set_config('zakatech.view','horama_ward_names',true);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name,id),'[]') INTO result FROM cloud_emr.wards WHERE hospital_id=h;
 PERFORM set_config('zakatech.view','',true);
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION cloud_emr.horama_ward_names() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_ward_names() TO zak_cloud_runtime;
COMMIT;
