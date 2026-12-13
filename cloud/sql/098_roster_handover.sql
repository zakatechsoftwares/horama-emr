-- 098: duty roster (hospital administrators plan; every active staff member reads the roster and their own shifts)
-- and shift handover notes (any active staff member submits; a different staff member of the same department takes over).
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.any_staff() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT cloud_core.staff_actor(ARRAY['ADMIN','PROPRIETOR','DOCTOR','NURSE','RECEPTIONIST','CASHIER','PHARMACIST','LAB_SCIENTIST','LAB_TECHNICIAN','PHYSIOTHERAPIST','ACCOUNTANT','RADIOLOGIST'])
$$;
REVOKE ALL ON FUNCTION cloud_core.any_staff() FROM PUBLIC;
CREATE FUNCTION cloud_core.office_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='staff_office' AND cloud_core.any_staff() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cloud_core.office_scope(uuid) FROM PUBLIC;
CREATE POLICY office_roster_read ON cloud_emr.duty_rosters FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.office_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY office_roster_insert ON cloud_emr.duty_rosters FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.office_scope(hospital_id) AND "createdById"=cloud_core.hmo_admin());
CREATE POLICY office_roster_update ON cloud_emr.duty_rosters FOR UPDATE TO zak_cloud_owner USING(cloud_core.office_scope(hospital_id) AND cloud_core.hmo_admin() IS NOT NULL) WITH CHECK(cloud_core.office_scope(hospital_id) AND "updatedById"=cloud_core.hmo_admin());
CREATE POLICY office_roster_delete ON cloud_emr.duty_rosters FOR DELETE TO zak_cloud_owner USING(cloud_core.office_scope(hospital_id) AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY office_handover_read ON cloud_emr.handover_notes FOR SELECT TO zak_cloud_owner USING((SELECT cloud_core.office_scope(cloud_core.context_hospital())) AND hospital_id=(SELECT cloud_core.context_hospital()));
CREATE POLICY office_handover_insert ON cloud_emr.handover_notes FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.office_scope(hospital_id) AND "submittedById"=cloud_core.any_staff() AND "takenOverById" IS NULL);
CREATE POLICY office_handover_takeover ON cloud_emr.handover_notes FOR UPDATE TO zak_cloud_owner USING(cloud_core.office_scope(hospital_id) AND "takenOverById" IS NULL AND "submittedById"<>cloud_core.any_staff()) WITH CHECK(cloud_core.office_scope(hospital_id) AND "takenOverById"=cloud_core.any_staff());
CREATE POLICY office_audit_read ON cloud_emr.audit_logs FOR SELECT TO zak_cloud_owner USING(cloud_core.office_scope(hospital_id) AND action LIKE 'CLOUD_OFFICE_%');
CREATE POLICY office_audit_insert ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.office_scope(hospital_id) AND "userId"=cloud_core.any_staff() AND action LIKE 'CLOUD_OFFICE_%');

CREATE FUNCTION cloud_emr.staff_office(task text,d jsonb,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();me text:=cloud_core.any_staff();admin text:=cloud_core.hmo_admin();now_utc timestamp:=now() AT TIME ZONE 'UTC';
 today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;rid text;n int;out jsonb;f date;t date;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Active hospital staff required' USING ERRCODE='42501';END IF;
 IF d IS NULL OR jsonb_typeof(d)<>'object' THEN d:='{}'::jsonb;END IF;
 PERFORM set_config('zakatech.view','staff_office',true);
 IF task NOT IN ('roster.week','roster.mine','handover.list') THEN
  IF req IS NULL THEN RAISE EXCEPTION 'Request key required' USING ERRCODE='22023';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:office:'||h::text,0));
  IF EXISTS(SELECT 1 FROM cloud_emr.audit_logs WHERE hospital_id=h AND id='office-'||req::text) THEN PERFORM set_config('zakatech.view','',true);RETURN jsonb_build_object('replayed',true);END IF;
 END IF;
 IF task='roster.week' THEN
  f:=coalesce((d->>'from')::date,today-extract(isodow FROM today)::int+1);t:=f+6;
  IF (d->>'from') IS NOT NULL AND abs((d->>'from')::date-today)>400 THEN RAISE EXCEPTION 'Date out of range' USING ERRCODE='22023';END IF;
  out:=jsonb_build_object('from',f,'to',t,'canEdit',admin IS NOT NULL,
   'staff',(SELECT coalesce(jsonb_agg(jsonb_build_object('staffId',u.id,'firstName',u."firstName",'lastName',u."lastName",'role',u.role::text) ORDER BY u.role,u."lastName",u."firstName"),'[]') FROM cloud_emr.users u WHERE u.hospital_id=h AND u."isActive"),
   'shifts',(SELECT coalesce(jsonb_agg(jsonb_build_object('rosterId',r.id,'staffId',r."userId",'date',r.date,'shift',r.shift,'shiftHours',r."shiftHours",'department',r.department,'remarks',r.remarks) ORDER BY r.date,r.shift),'[]') FROM cloud_emr.duty_rosters r WHERE r.hospital_id=h AND r.date BETWEEN f AND t));
 ELSIF task='roster.mine' THEN
  out:=(SELECT coalesce(jsonb_agg(jsonb_build_object('date',r.date,'shift',r.shift,'shiftHours',r."shiftHours",'department',r.department,'remarks',r.remarks) ORDER BY r.date),'[]') FROM cloud_emr.duty_rosters r WHERE r.hospital_id=h AND r."userId"=me AND r.date BETWEEN today AND today+27);
 ELSIF task='roster.set' THEN
  IF admin IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
  IF NOT EXISTS(SELECT 1 FROM cloud_emr.users WHERE hospital_id=h AND id=d->>'staffId' AND "isActive") OR (d->>'date')::date NOT BETWEEN today-31 AND today+366
   OR coalesce(d->>'shift','') NOT IN ('MORNING','AFTERNOON','NIGHT','DAY','ON_CALL','OFF','LEAVE') OR length(trim(coalesce(d->>'department',''))) NOT BETWEEN 2 AND 100
   OR length(coalesce(d->>'shiftHours',''))>40 OR length(coalesce(d->>'remarks',''))>500 THEN RAISE EXCEPTION 'Invalid roster entry' USING ERRCODE='22023';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.duty_rosters(hospital_id,id,"userId",shift,"shiftHours",department,date,"createdById",remarks,"updatedAt")
  VALUES(h,rid,d->>'staffId',d->>'shift',nullif(trim(coalesce(d->>'shiftHours','')),''),trim(d->>'department'),(d->>'date')::date,admin,nullif(trim(coalesce(d->>'remarks','')),''),now_utc)
  ON CONFLICT(hospital_id,"userId",date) DO UPDATE SET shift=EXCLUDED.shift,"shiftHours"=EXCLUDED."shiftHours",department=EXCLUDED.department,remarks=EXCLUDED.remarks,"updatedById"=admin,"updatedAt"=now_utc
  RETURNING id INTO rid;
  out:=jsonb_build_object('rosterId',rid,'saved',true);
 ELSIF task='roster.clear' THEN
  IF admin IS NULL THEN RAISE EXCEPTION 'Hospital administrator required' USING ERRCODE='42501';END IF;
  DELETE FROM cloud_emr.duty_rosters WHERE hospital_id=h AND id=d->>'rosterId' RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Roster entry not found' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('rosterId',rid,'cleared',true);
 ELSIF task='handover.list' THEN
  out:=(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x."createdAt" DESC),'[]') FROM (
   SELECT n.id AS "handoverId",n.shift,n.department,n.notes,(n."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "createdAt",
    s."firstName"||' '||s."lastName" AS "submittedBy",n."submittedById"=me AS mine,
    CASE WHEN o.id IS NULL THEN NULL ELSE o."firstName"||' '||o."lastName" END AS "takenOverBy",n."takeOverNotes",(n."updatedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos') AS "updatedAt"
   FROM cloud_emr.handover_notes n LEFT JOIN cloud_emr.users s ON s.hospital_id=n.hospital_id AND s.id=n."submittedById" LEFT JOIN cloud_emr.users o ON o.hospital_id=n.hospital_id AND o.id=n."takenOverById"
   WHERE n.hospital_id=h AND n."createdAt">now_utc-interval '7 days' AND (d->>'department' IS NULL OR n.department=d->>'department') ORDER BY n."createdAt" DESC LIMIT 200) x);
 ELSIF task='handover.submit' THEN
  IF coalesce(d->>'shift','') NOT IN ('MORNING','AFTERNOON','NIGHT','DAY','ON_CALL') OR length(trim(coalesce(d->>'department',''))) NOT BETWEEN 2 AND 100 OR length(trim(coalesce(d->>'notes',''))) NOT BETWEEN 5 AND 12000 THEN RAISE EXCEPTION 'Invalid handover' USING ERRCODE='22023';END IF;
  rid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.handover_notes(hospital_id,id,shift,department,notes,"submittedById","updatedAt") VALUES(h,rid,d->>'shift',trim(d->>'department'),trim(d->>'notes'),me,now_utc);
  out:=jsonb_build_object('handoverId',rid,'saved',true);
 ELSIF task='handover.takeover' THEN
  IF length(coalesce(d->>'notes',''))>4000 THEN RAISE EXCEPTION 'Invalid takeover' USING ERRCODE='22023';END IF;
  UPDATE cloud_emr.handover_notes SET "takenOverById"=me,"takeOverNotes"=nullif(trim(coalesce(d->>'notes','')),''),"updatedAt"=now_utc
   WHERE hospital_id=h AND id=d->>'handoverId' AND "takenOverById" IS NULL AND "submittedById"<>me RETURNING id INTO rid;
  IF rid IS NULL THEN RAISE EXCEPTION 'Handover not available to take over' USING ERRCODE='P0002';END IF;
  out:=jsonb_build_object('handoverId',rid,'takenOver',true);
 ELSE
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='P0002';
 END IF;
 IF task NOT IN ('roster.week','roster.mine','handover.list') THEN
  INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(h,'office-'||req::text,me,'CLOUD_OFFICE_'||upper(replace(task,'.','_')),'StaffOffice',rid);
 END IF;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.staff_office(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.staff_office(text,jsonb,uuid) TO zak_cloud_runtime;
COMMIT;
