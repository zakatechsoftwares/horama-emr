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
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)',
 $x$'roomId',id,'name',name,'active',"isActive") ORDER BY name),'[]') FROM cloud_emr.theater_rooms$x$,
 $x$'roomId',id,'name',name,'active',"isActive",'description',description) ORDER BY name),'[]') FROM cloud_emr.theater_rooms$x$);
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)',
 $x$THEN RAISE EXCEPTION 'Invalid theatre room' USING ERRCODE='22023';END IF;$x$,
 $x$OR length(coalesce(d->>'description',''))>500 THEN RAISE EXCEPTION 'Invalid theatre room' USING ERRCODE='22023';END IF;$x$);
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)',
 $x$INSERT INTO cloud_emr.theater_rooms(hospital_id,id,name,"isActive") VALUES(h,rid,nm,(d->>'active')::boolean)$x$,
 $x$INSERT INTO cloud_emr.theater_rooms(hospital_id,id,name,"isActive",description) VALUES(h,rid,nm,(d->>'active')::boolean,nullif(trim(d->>'description'),''))$x$);
SELECT pg_temp.patch_horama('cloud_emr.hospital_setup(text,jsonb,uuid)',
 $x$UPDATE cloud_emr.theater_rooms SET name=nm,"isActive"=(d->>'active')::boolean WHERE$x$,
 $x$UPDATE cloud_emr.theater_rooms SET name=nm,"isActive"=(d->>'active')::boolean,description=CASE WHEN d?'description' THEN nullif(trim(d->>'description'),'') ELSE description END WHERE$x$);

CREATE POLICY horama_incident_staff_read ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.horama_incident_staff',true)='on');

CREATE FUNCTION cloud_emr.horama_incidents(p_id uuid) RETURNS jsonb LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); result jsonb;
BEGIN
 IF cloud_core.staff_actor(ARRAY['ADMIN','PROPRIETOR']) IS NULL THEN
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
  AND (p_id IS NULL OR id=p_id) ORDER BY created_at DESC,id LIMIT 100)c
 LEFT JOIN cloud_emr.users u ON u.hospital_id=c.hospital_id AND u.id=c.reporter;
 PERFORM set_config('zakatech.view','',true);
 PERFORM set_config('zakatech.horama_incident_staff','off',true);
 RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION cloud_emr.horama_incidents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.horama_incidents(uuid) TO zak_cloud_runtime;
COMMIT;
