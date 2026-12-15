-- Candidate elective theatre booking and preoperative documentation only.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.theatre_staff (
 hospital_id uuid NOT NULL,staff_id text NOT NULL,duty text NOT NULL CHECK(duty IN ('SURGEON','ANAESTHETIST','SCRUB_NURSE','CIRCULATING_NURSE')),
 PRIMARY KEY(hospital_id,staff_id,duty),FOREIGN KEY(hospital_id,staff_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_core.theatre_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.theatre_staff FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.theatre_staff FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY theatre_roster_read ON cloud_core.theatre_staff FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR staff_id=cloud_core.clinical_actor('NURSE')));
CREATE FUNCTION cloud_core.theatre_role(p_staff text,p_duty text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_core.theatre_staff s JOIN cloud_emr.users u ON u.hospital_id=s.hospital_id AND u.id=s.staff_id WHERE s.hospital_id=cloud_core.context_hospital() AND s.staff_id=p_staff AND s.duty=p_duty AND u."isActive" AND ((p_duty IN ('SURGEON','ANAESTHETIST') AND u.role='DOCTOR') OR (p_duty IN ('SCRUB_NURSE','CIRCULATING_NURSE') AND u.role='NURSE')))
$$;
REVOKE ALL ON FUNCTION cloud_core.theatre_role(text,text) FROM PUBLIC;
CREATE POLICY theatre_room_read ON cloud_emr.theater_rooms FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY theatre_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND category='SURGICAL_PROCEDURE' AND "isActive" AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
ALTER TABLE cloud_emr.theater_cases ADD COLUMN cloud_planned_service_id text,ADD COLUMN cloud_booking_request uuid;
ALTER TABLE cloud_emr.theater_cases ADD FOREIGN KEY(hospital_id,cloud_planned_service_id) REFERENCES cloud_emr.services(hospital_id,id) ON DELETE RESTRICT;
ALTER TABLE cloud_emr.theater_cases ADD FOREIGN KEY(hospital_id,"admissionId","patientId") REFERENCES cloud_emr.admissions(hospital_id,id,"patientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.theater_cases ADD FOREIGN KEY(hospital_id,"encounterId","patientId") REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_theatre_booking_request ON cloud_emr.theater_cases(hospital_id,cloud_booking_request) WHERE cloud_booking_request IS NOT NULL;
CREATE UNIQUE INDEX cloud_theatre_source ON cloud_emr.theater_cases(hospital_id,"encounterId") WHERE cloud_booking_request IS NOT NULL AND status<>'CANCELLED';
CREATE POLICY theatre_case_read ON cloud_emr.theater_cases FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_booking_request IS NOT NULL AND ("surgeonId"=cloud_core.clinical_actor('DOCTOR') OR "anaesthetistId"=cloud_core.clinical_actor('DOCTOR') OR "scrubNurseId"=cloud_core.clinical_actor('NURSE') OR "circulatingNurseId"=cloud_core.clinical_actor('NURSE')));
CREATE POLICY theatre_case_insert ON cloud_emr.theater_cases FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='SCHEDULED' AND priority='ELECTIVE' AND cloud_booking_request IS NOT NULL AND cloud_planned_service_id IS NOT NULL AND "createdById"=cloud_core.clinical_actor('DOCTOR') AND "surgeonId"="createdById" AND "admissionId" IS NOT NULL AND "theaterRoomId" IS NOT NULL AND "scheduledEnd">"scheduledStart" AND "anaesthetistId" IS NOT NULL AND "scrubNurseId" IS NOT NULL AND "circulatingNurseId" IS NOT NULL);
-- Occupancy ledger contains no patient or procedure data; all bookings go through one lock.
CREATE TABLE cloud_emr.cloud_theatre_slots(
 hospital_id uuid NOT NULL,case_id text NOT NULL,resource_kind text NOT NULL CHECK(resource_kind IN ('ROOM','STAFF')),resource_id text NOT NULL,
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL,CHECK(ends_at>starts_at),
 PRIMARY KEY(hospital_id,case_id,resource_kind,resource_id),FOREIGN KEY(hospital_id,case_id) REFERENCES cloud_emr.theater_cases(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_theatre_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_theatre_slots FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_theatre_slots FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE INDEX cloud_theatre_resource_time ON cloud_emr.cloud_theatre_slots(hospital_id,resource_kind,resource_id,starts_at,ends_at);
CREATE POLICY theatre_slot_read ON cloud_emr.cloud_theatre_slots FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY theatre_slot_insert ON cloud_emr.cloud_theatre_slots FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_slots.hospital_id AND c.id=cloud_theatre_slots.case_id AND c."surgeonId"=cloud_core.clinical_actor('DOCTOR') AND c.status='SCHEDULED' AND c."scheduledStart"=cloud_theatre_slots.starts_at AT TIME ZONE 'UTC' AND c."scheduledEnd"=cloud_theatre_slots.ends_at AT TIME ZONE 'UTC' AND ((cloud_theatre_slots.resource_kind='ROOM' AND cloud_theatre_slots.resource_id=c."theaterRoomId") OR (cloud_theatre_slots.resource_kind='STAFF' AND cloud_theatre_slots.resource_id IN (c."surgeonId",c."anaesthetistId",c."scrubNurseId",c."circulatingNurseId")))));
ALTER TABLE cloud_emr.anaesthesia_records ADD COLUMN cloud_preop_assessed_at timestamptz;
ALTER TABLE cloud_emr.theater_cases ADD UNIQUE(hospital_id,id,"patientId");
ALTER TABLE cloud_emr.anaesthesia_records ADD FOREIGN KEY(hospital_id,"theaterCaseId","patientId") REFERENCES cloud_emr.theater_cases(hospital_id,id,"patientId") ON DELETE RESTRICT;
CREATE POLICY theatre_preop_read ON cloud_emr.anaesthesia_records FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_preop_assessed_at IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=anaesthesia_records.hospital_id AND c.id=anaesthesia_records."theaterCaseId" AND c."patientId"=anaesthesia_records."patientId"));
CREATE POLICY theatre_preop_insert ON cloud_emr.anaesthesia_records FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='PREOP' AND cloud_preop_assessed_at IS NOT NULL AND "anaesthesiaStartTime" IS NULL AND "inductionTime" IS NULL AND "createdById"=cloud_core.clinical_actor('DOCTOR') AND "anaesthetistId"="createdById" AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=anaesthesia_records.hospital_id AND c.id=anaesthesia_records."theaterCaseId" AND c."patientId"=anaesthesia_records."patientId" AND c."anaesthetistId"=anaesthesia_records."anaesthetistId" AND c.status='SCHEDULED'));
CREATE POLICY theatre_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('THEATRE_CASE_BOOKED','THEATRE_PREOP_RECORDED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.book_theatre(p_enc text,p_room text,p_service text,p_start timestamptz,p_end timestamptz,p_anaesthetist text,p_scrub text,p_circulating text,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); e cloud_emr.encounters%ROWTYPE; cid text:=gen_random_uuid()::text; label text; team text[];
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_start IS NULL OR p_end IS NULL OR p_start<now() OR p_end<=p_start OR p_end-p_start>interval '24 hours' OR p_start>now()+interval '365 days' OR p_room IS NULL OR p_service IS NULL THEN RAISE EXCEPTION 'Invalid elective booking' USING ERRCODE='22023'; END IF;
 team:=ARRAY[doc,p_anaesthetist,p_scrub,p_circulating];
 IF (SELECT count(DISTINCT v) FROM unnest(team) v)<>4 OR NOT cloud_core.theatre_role(p_anaesthetist,'ANAESTHETIST') OR NOT cloud_core.theatre_role(p_scrub,'SCRUB_NURSE') OR NOT cloud_core.theatre_role(p_circulating,'CIRCULATING_NURSE') THEN RAISE EXCEPTION 'Four distinct configured team members required' USING ERRCODE='22023'; END IF;
 SELECT * INTO e FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_enc AND "doctorId"=doc AND type='INPATIENT' AND status='LOCKED' AND cloud_round_request_id IS NOT NULL;
 IF NOT FOUND OR e."admissionId" IS NULL THEN RAISE EXCEPTION 'Assigned inpatient round not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||e."admissionId",0));
 PERFORM 1 FROM cloud_emr.admissions WHERE hospital_id=tenant AND id=e."admissionId" AND "patientId"=e."patientId" AND status='ACTIVE' AND "admittedById"=doc AND cloud_discharge_requested_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active assigned admission not found' USING ERRCODE='P0002'; END IF;
 PERFORM 1 FROM cloud_emr.theater_rooms WHERE hospital_id=tenant AND id=p_room AND "isActive";
 IF NOT FOUND THEN RAISE EXCEPTION 'Active room not found' USING ERRCODE='P0002'; END IF;
 SELECT name INTO label FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND "isActive" AND category='SURGICAL_PROCEDURE';
 IF NOT FOUND THEN RAISE EXCEPTION 'Active surgical service not found' USING ERRCODE='P0002'; END IF;
 -- All reservation insertions share this per-tenant lock, including across doctors.
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':theatre-schedule',0));
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_slots WHERE hospital_id=tenant AND starts_at<p_end AND ends_at>p_start AND ((resource_kind='ROOM' AND resource_id=p_room) OR (resource_kind='STAFF' AND resource_id=ANY(team)))) THEN RAISE EXCEPTION 'Theatre room or team has an overlapping booking' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.theater_cases(hospital_id,id,"patientId","encounterId","admissionId","theaterRoomId","procedureName",priority,"scheduledStart","scheduledEnd",status,"surgeonId","anaesthetistId","scrubNurseId","circulatingNurseId","createdById","updatedAt",cloud_planned_service_id,cloud_booking_request)
 VALUES(tenant,cid,e."patientId",e.id,e."admissionId",p_room,label,'ELECTIVE',p_start AT TIME ZONE 'UTC',p_end AT TIME ZONE 'UTC','SCHEDULED',doc,p_anaesthetist,p_scrub,p_circulating,doc,now() AT TIME ZONE 'UTC',p_service,p_request);
 INSERT INTO cloud_emr.cloud_theatre_slots(hospital_id,case_id,resource_kind,resource_id,starts_at,ends_at) VALUES(tenant,cid,'ROOM',p_room,p_start,p_end);
 INSERT INTO cloud_emr.cloud_theatre_slots(hospital_id,case_id,resource_kind,resource_id,starts_at,ends_at) SELECT tenant,cid,'STAFF',v,p_start,p_end FROM unnest(team) v;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_CASE_BOOKED','TheaterCase',cid);
 RETURN jsonb_build_object('id',cid,'status','SCHEDULED','procedureName',label,'financialClearancePending',true);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.book_theatre(text,text,text,timestamptz,timestamptz,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.book_theatre(text,text,text,timestamptz,timestamptz,text,text,text,uuid) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_theatre_preop(p_case text,p_asa text,p_note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; aid text:=gen_random_uuid()::text;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 IF p_asa IS NOT NULL AND p_asa NOT IN ('I','II','III','IV','V','VI','IE','IIE','IIIE','IVE','VE','VIE') OR length(trim(coalesce(p_note,''))) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Documented preoperative assessment required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "anaesthetistId"=doc AND status='SCHEDULED' AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned scheduled case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 -- Explicit assignment grants only the case and its pre-op document; no wider admission chart.
 PERFORM 1 FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "anaesthetistId"=doc AND status='SCHEDULED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Case changed' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.anaesthesia_records(hospital_id,id,"theaterCaseId","patientId","anaesthetistId","asaGrade","preOpAssessmentNotes",status,"createdById","updatedAt",cloud_preop_assessed_at)
 VALUES(tenant,aid,c.id,c."patientId",doc,p_asa,p_note,'PREOP',doc,now() AT TIME ZONE 'UTC',now());
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_PREOP_RECORDED','AnaesthesiaRecord',aid);
 RETURN jsonb_build_object('id',aid,'caseId',c.id,'status','PREOP','clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_theatre_preop(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_theatre_preop(text,text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_theatre_case(p_case text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); c jsonb; a jsonb;
BEGIN
 IF cloud_core.clinical_actor('DOCTOR') IS NULL AND cloud_core.clinical_actor('NURSE') IS NULL THEN RAISE EXCEPTION 'Unauthorized clinician' USING ERRCODE='42501'; END IF;
 SELECT to_jsonb(t)-'hospital_id'-'cloud_booking_request' INTO c FROM cloud_emr.theater_cases t WHERE hospital_id=tenant AND id=p_case AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned theatre case not found' USING ERRCODE='P0002'; END IF;
 SELECT to_jsonb(t)-'hospital_id' INTO a FROM cloud_emr.anaesthesia_records t WHERE hospital_id=tenant AND "theaterCaseId"=p_case AND cloud_preop_assessed_at IS NOT NULL;
 RETURN jsonb_build_object('case',c,'preoperativeAssessment',a,'clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_theatre_case(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_theatre_case(text) TO zak_cloud_runtime;
COMMIT;
