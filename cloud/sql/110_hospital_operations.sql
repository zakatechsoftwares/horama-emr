-- 110: hospital-scoped requisitions, incident reviews and staff activity reports.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;

CREATE TABLE cloud_emr.operations_cases (
 hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('requisition','incident')),
 reporter text NOT NULL,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 4000),
 department text NOT NULL CHECK(length(department) BETWEEN 1 AND 100),
 severity text,
 items jsonb,
 total numeric(14,2),
 status text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,reporter) REFERENCES cloud_emr.users(hospital_id,id),
 CHECK ((kind='incident' AND severity IS NOT NULL AND severity IN ('LOW','MEDIUM','HIGH','CRITICAL') AND items IS NULL AND total IS NULL
   AND status IN ('OPEN','INVESTIGATING','RESOLVED','CLOSED'))
  OR (kind='requisition' AND severity IS NULL AND items IS NOT NULL AND jsonb_typeof(items)='array' AND total IS NOT NULL AND total>0
   AND status IN ('PENDING','APPROVED','REJECTED','DELIVERY_ACKNOWLEDGED','RECEIPTS_VERIFIED','RECEIPTS_REJECTED')))
);
CREATE INDEX operations_cases_list ON cloud_emr.operations_cases(hospital_id,kind,updated_at DESC,id);
CREATE TABLE cloud_emr.operations_events (
 hospital_id uuid NOT NULL,
 case_id uuid NOT NULL,
 request_id uuid NOT NULL,
 actor text NOT NULL,
 task text NOT NULL,
 payload_hash text NOT NULL,
 note text CHECK(length(note)<=4000),
 status text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,request_id),
 FOREIGN KEY(hospital_id,case_id) REFERENCES cloud_emr.operations_cases(hospital_id,id),
 FOREIGN KEY(hospital_id,actor) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE INDEX operations_events_case ON cloud_emr.operations_events(hospital_id,case_id,created_at);
ALTER TABLE cloud_emr.operations_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.operations_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.operations_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.operations_events FORCE ROW LEVEL SECURITY;

CREATE FUNCTION cloud_core.operations_reviewer(kind text) RETURNS text
LANGUAGE sql STABLE SET search_path=pg_catalog,cloud_core AS $$
 SELECT cloud_core.staff_actor(CASE WHEN kind='requisition' THEN ARRAY['ADMIN','PROPRIETOR','ACCOUNTANT'] ELSE ARRAY['ADMIN','PROPRIETOR'] END)
$$;
REVOKE ALL ON FUNCTION cloud_core.operations_reviewer(text) FROM PUBLIC;

CREATE POLICY operations_read ON cloud_emr.operations_cases FOR SELECT TO zak_cloud_owner USING(
 hospital_id=(SELECT cloud_core.context_hospital()) AND (SELECT current_setting('zakatech.view',true))='operations'
 AND (reporter=(SELECT cloud_core.any_staff()) OR cloud_core.operations_reviewer(kind) IS NOT NULL));
CREATE POLICY operations_insert ON cloud_emr.operations_cases FOR INSERT TO zak_cloud_owner WITH CHECK(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='operations' AND reporter=cloud_core.any_staff());
CREATE POLICY operations_update ON cloud_emr.operations_cases FOR UPDATE TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='operations'
 AND (reporter=cloud_core.any_staff() OR cloud_core.staff_actor(ARRAY['ADMIN','PROPRIETOR']) IS NOT NULL))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='operations');
CREATE POLICY operations_events_read ON cloud_emr.operations_events FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.operations_cases c WHERE c.hospital_id=operations_events.hospital_id AND c.id=operations_events.case_id));
CREATE POLICY operations_events_insert ON cloud_emr.operations_events FOR INSERT TO zak_cloud_owner WITH CHECK(
 hospital_id=cloud_core.context_hospital() AND actor=cloud_core.any_staff()
 AND EXISTS(SELECT 1 FROM cloud_emr.operations_cases c WHERE c.hospital_id=operations_events.hospital_id AND c.id=operations_events.case_id));

CREATE FUNCTION cloud_emr.operations(kind_arg text, task_arg text, d jsonb, req uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE
 h uuid:=cloud_core.context_hospital(); me text:=cloud_core.any_staff();
 manager text:=cloud_core.staff_actor(ARRAY['ADMIN','PROPRIETOR']);
 record_id uuid; wanted text; note_text text; normalized_items jsonb;
 amount numeric; out jsonb; entry cloud_emr.operations_cases%ROWTYPE;
 previous cloud_emr.operations_events%ROWTYPE;
 request_task text:=kind_arg||'.'||task_arg;
 payload_hash text:=md5(d::text);
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Active hospital staff required' USING ERRCODE='42501'; END IF;
 IF kind_arg IS NULL OR kind_arg NOT IN ('incident','requisition') OR jsonb_typeof(d) IS DISTINCT FROM 'object' OR req IS NULL THEN
  RAISE EXCEPTION 'Invalid request' USING ERRCODE='22023';
 END IF;
 PERFORM set_config('zakatech.view','operations',true);

 IF task_arg='list' THEN
  SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.updated_at DESC,c.id),'[]') INTO out
  FROM (SELECT id,title,department,severity,total,status,created_at,reporter=me AS own,updated_at
        FROM cloud_emr.operations_cases WHERE hospital_id=h AND kind=kind_arg ORDER BY updated_at DESC,id LIMIT 100)c;
  PERFORM set_config('zakatech.view','',true);
  RETURN jsonb_build_object('records',out,'canReview',manager IS NOT NULL);
 END IF;
 IF task_arg='read' THEN
  SELECT to_jsonb(c)||jsonb_build_object('own',c.reporter=me,'events',(
   SELECT coalesce(jsonb_agg(jsonb_build_object('task',e.task,'note',e.note,'status',e.status,'at',e.created_at,'by',e.actor) ORDER BY e.created_at),'[]')
   FROM cloud_emr.operations_events e WHERE e.hospital_id=h AND e.case_id=c.id
  )) INTO out FROM cloud_emr.operations_cases c WHERE c.hospital_id=h AND c.kind=kind_arg AND c.id=(d->>'id')::uuid;
  IF out IS NULL THEN RAISE EXCEPTION 'Record unavailable' USING ERRCODE='P0002'; END IF;
  PERFORM set_config('zakatech.view','',true);
  RETURN out - 'hospital_id';
 END IF;

 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN
  RAISE EXCEPTION 'Active hospital required' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(h::text||req::text,0));
 SELECT * INTO previous FROM cloud_emr.operations_events WHERE hospital_id=h AND request_id=req;
 IF FOUND THEN
  IF previous.actor<>me OR previous.task<>request_task OR previous.payload_hash<>payload_hash THEN
   RAISE EXCEPTION 'Request id already used' USING ERRCODE='23505';
  END IF;
  PERFORM set_config('zakatech.view','',true);
  RETURN jsonb_build_object('id',previous.case_id,'replayed',true);
 END IF;

 IF task_arg='create' THEN
  IF coalesce(length(btrim(d->>'title')),0) NOT BETWEEN 1 AND 200
    OR coalesce(length(btrim(d->>'description')),0) NOT BETWEEN 1 AND 4000
    OR coalesce(length(btrim(d->>'department')),0) NOT BETWEEN 1 AND 100 THEN
   RAISE EXCEPTION 'Title, description and department are required' USING ERRCODE='22023';
  END IF;
  IF kind_arg='incident' THEN
   IF coalesce(d->>'severity','') NOT IN ('LOW','MEDIUM','HIGH','CRITICAL') THEN
    RAISE EXCEPTION 'Invalid severity' USING ERRCODE='22023';
   END IF;
   wanted:='OPEN';
  ELSE
   IF cloud_core.staff_actor(ARRAY['ACCOUNTANT']) IS NOT NULL THEN RAISE EXCEPTION 'Requesting staff required' USING ERRCODE='42501'; END IF;
   IF jsonb_typeof(d->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Purchase items required' USING ERRCODE='22023'; END IF;
   IF jsonb_array_length(d->'items') NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Use 1 to 20 items' USING ERRCODE='22023'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(d->'items') AS i
      WHERE jsonb_typeof(i) IS DISTINCT FROM 'object' OR coalesce(length(btrim(i->>'name')),0) NOT BETWEEN 1 AND 150
       OR coalesce(i->>'quantity','') !~ '^[1-9][0-9]{0,3}$'
       OR coalesce(i->>'unitPrice','') !~ '^[0-9]{1,7}(\.[0-9]{1,2})?$') THEN
    RAISE EXCEPTION 'Invalid item, quantity or unit price' USING ERRCODE='22023';
   END IF;
   SELECT jsonb_agg(jsonb_build_object('name',btrim(i->>'name'),'quantity',(i->>'quantity')::int,'unitPrice',(i->>'unitPrice')::numeric) ORDER BY n),
     sum((i->>'quantity')::int*(i->>'unitPrice')::numeric)
    INTO normalized_items,amount FROM jsonb_array_elements(d->'items') WITH ORDINALITY AS x(i,n);
   IF amount<=0 THEN RAISE EXCEPTION 'Enter a positive requisition total' USING ERRCODE='22023'; END IF;
   wanted:='PENDING';
  END IF;
  INSERT INTO cloud_emr.operations_cases(hospital_id,kind,reporter,title,description,department,severity,items,total,status)
  VALUES(h,kind_arg,me,btrim(d->>'title'),btrim(d->>'description'),btrim(d->>'department'),
   CASE WHEN kind_arg='incident' THEN d->>'severity' END,normalized_items,amount,wanted) RETURNING id INTO record_id;
 ELSE
  SELECT * INTO entry FROM cloud_emr.operations_cases WHERE hospital_id=h AND kind=kind_arg AND id=(d->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Record unavailable' USING ERRCODE='P0002'; END IF;
  record_id:=entry.id;
  wanted:=entry.status;
  note_text:=nullif(btrim(d->>'note'),'');
  IF length(note_text)>4000 THEN RAISE EXCEPTION 'Note is too long' USING ERRCODE='22023'; END IF;
  IF kind_arg='incident' AND task_arg='respond' THEN
   IF entry.reporter<>me AND manager IS NULL THEN RAISE EXCEPTION 'Report access required' USING ERRCODE='42501'; END IF;
   IF entry.status='CLOSED' OR note_text IS NULL THEN RAISE EXCEPTION 'An open incident and response are required' USING ERRCODE='22023'; END IF;
  ELSIF kind_arg='incident' AND task_arg='status' THEN
   IF manager IS NULL THEN RAISE EXCEPTION 'Review permission required' USING ERRCODE='42501'; END IF;
   wanted:=d->>'status';
   IF coalesce(wanted,'') NOT IN ('OPEN','INVESTIGATING','RESOLVED','CLOSED') OR wanted=entry.status THEN
    RAISE EXCEPTION 'Select a new incident status' USING ERRCODE='22023';
   END IF;
  ELSIF kind_arg='requisition' AND task_arg='deliver' THEN
   IF entry.reporter<>me THEN RAISE EXCEPTION 'Request owner required' USING ERRCODE='42501'; END IF;
   IF entry.status NOT IN ('APPROVED','RECEIPTS_REJECTED') OR note_text IS NULL THEN
    RAISE EXCEPTION 'An approved request and receipt reference are required' USING ERRCODE='22023';
   END IF;
   wanted:='DELIVERY_ACKNOWLEDGED';
  ELSIF kind_arg='requisition' AND task_arg IN ('review','verify') THEN
   IF manager IS NULL THEN RAISE EXCEPTION 'Review permission required' USING ERRCODE='42501'; END IF;
   wanted:=d->>'status';
   IF NOT coalesce((task_arg='review' AND entry.status='PENDING' AND wanted IN ('APPROVED','REJECTED'))
       OR (task_arg='verify' AND entry.status='DELIVERY_ACKNOWLEDGED' AND wanted IN ('RECEIPTS_VERIFIED','RECEIPTS_REJECTED')),false)
      OR (wanted IN ('REJECTED','RECEIPTS_REJECTED') AND note_text IS NULL) THEN
    RAISE EXCEPTION 'Invalid decision or missing rejection reason' USING ERRCODE='22023';
   END IF;
  ELSE
   RAISE EXCEPTION 'Unsupported action' USING ERRCODE='22023';
  END IF;
  UPDATE cloud_emr.operations_cases SET status=wanted,updated_at=clock_timestamp() WHERE hospital_id=h AND id=record_id;
 END IF;
 INSERT INTO cloud_emr.operations_events(hospital_id,case_id,request_id,actor,task,payload_hash,note,status)
 VALUES(h,record_id,req,me,request_task,payload_hash,note_text,wanted);
 PERFORM set_config('zakatech.view','',true);
 RETURN jsonb_build_object('id',record_id,'status',wanted);
END;
$$;
REVOKE ALL ON FUNCTION cloud_emr.operations(text,text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.operations(text,text,jsonb,uuid) TO zak_cloud_runtime;

CREATE FUNCTION cloud_core.performance_scope(h uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='staff_performance'
  AND cloud_core.staff_actor(ARRAY['ADMIN','PROPRIETOR','ACCOUNTANT']) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION cloud_core.performance_scope(uuid) FROM PUBLIC;
-- The report checks the role before selecting users. A policy on users cannot
-- call staff_actor(), which itself selects users under row-level security.
CREATE POLICY staff_performance_users ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='staff_performance');
CREATE POLICY staff_performance_audit ON cloud_emr.audit_logs FOR SELECT TO zak_cloud_owner USING(
 cloud_core.performance_scope(hospital_id) AND action IN ('CONSULTATION_SUBMITTED','INVESTIGATION_DRAFT_ORDERED','PRESCRIPTION_DRAFT_ORDERED',
 'TRIAGE_RECORDED','MAR_DOSE_RECORDED','LAB_RESULT_VERIFIED','LAB_RESULT_ENTERED','PRESCRIPTION_DISPENSED',
 'CONSULTATION_PAYMENT_RECORDED','THEATRE_PAYMENT_RECORDED','PATIENT_REGISTERED'));

CREATE FUNCTION cloud_emr.staff_performance(d jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); start_day date:=(d->>'from')::date; end_day date:=(d->>'to')::date; out jsonb;
BEGIN
 IF cloud_core.staff_actor(ARRAY['ADMIN','PROPRIETOR','ACCOUNTANT']) IS NULL THEN
  RAISE EXCEPTION 'Staff performance access required' USING ERRCODE='42501';
 END IF;
 IF start_day IS NULL OR end_day IS NULL OR NOT isfinite(start_day) OR NOT isfinite(end_day) THEN
  RAISE EXCEPTION 'Valid dates required' USING ERRCODE='22023';
 END IF;
 IF end_day-start_day NOT BETWEEN 0 AND 92 OR end_day>(now() AT TIME ZONE 'Africa/Lagos')::date THEN
  RAISE EXCEPTION 'Choose up to 93 days ending today or earlier' USING ERRCODE='22023';
 END IF;
 PERFORM set_config('zakatech.view','staff_performance',true);
 WITH activity AS (
  SELECT a."userId" AS staff_id,a.action,count(*) AS total
  FROM cloud_emr.audit_logs a WHERE a.hospital_id=h
    AND a."createdAt">=start_day::timestamp-interval '1 hour'
    AND a."createdAt"<(end_day+1)::timestamp-interval '1 hour'
    AND a.action IN ('CONSULTATION_SUBMITTED','INVESTIGATION_DRAFT_ORDERED','PRESCRIPTION_DRAFT_ORDERED',
     'TRIAGE_RECORDED','MAR_DOSE_RECORDED','LAB_RESULT_VERIFIED','LAB_RESULT_ENTERED','PRESCRIPTION_DISPENSED',
     'CONSULTATION_PAYMENT_RECORDED','THEATRE_PAYMENT_RECORDED','PATIENT_REGISTERED')
  GROUP BY a."userId",a.action
 ), staff AS (
  SELECT u.id AS "staffId", u."firstName",u."lastName",u.role::text AS role,u."isActive" AS active,
   coalesce((SELECT jsonb_object_agg(a.action,a.total) FROM activity a WHERE a.staff_id=u.id),'{}') AS metrics
  FROM cloud_emr.users u WHERE u.hospital_id=h AND u.role IN ('DOCTOR','NURSE','LAB_SCIENTIST','LAB_TECHNICIAN','PHARMACIST','CASHIER','RECEPTIONIST')
   AND (u."isActive" OR EXISTS(SELECT 1 FROM activity a WHERE a.staff_id=u.id))
 )
 SELECT coalesce(jsonb_agg(to_jsonb(staff) ORDER BY role,"lastName","firstName","staffId"),'[]') INTO out FROM staff;
 PERFORM set_config('zakatech.view','',true);
 RETURN out;
END;
$$;
REVOKE ALL ON FUNCTION cloud_emr.staff_performance(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.staff_performance(jsonb) TO zak_cloud_runtime;
COMMIT;
