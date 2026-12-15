-- Isolated ANC booking/follow-up candidate, no clinical guidance or billing.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.anc_bookings ADD COLUMN cloud_source_encounter_id text;
ALTER TABLE cloud_emr.anc_bookings ADD FOREIGN KEY(hospital_id,cloud_source_encounter_id,"patientId") REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.anc_bookings ADD FOREIGN KEY(hospital_id,"bookingOfficerId") REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_active_anc_patient ON cloud_emr.anc_bookings(hospital_id,"patientId") WHERE status='ACTIVE';
ALTER TABLE cloud_emr.anc_followup_visits ADD FOREIGN KEY(hospital_id,"seenById") REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
ALTER TABLE cloud_emr.anc_followup_visits ADD COLUMN cloud_request_id uuid;
CREATE UNIQUE INDEX cloud_anc_followup_request ON cloud_emr.anc_followup_visits(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_anc_visit_number ON cloud_emr.anc_followup_visits(hospital_id,"bookingId","visitNumber");
CREATE TABLE cloud_core.anc_counters(hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),year int NOT NULL,last_number int NOT NULL CHECK(last_number BETWEEN 1 AND 2147483647),PRIMARY KEY(hospital_id,year));
ALTER TABLE cloud_core.anc_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.anc_counters FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.anc_counters FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY anc_counter_read ON cloud_core.anc_counters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY anc_counter_insert ON cloud_core.anc_counters FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL AND last_number=1);
CREATE POLICY anc_counter_update ON cloud_core.anc_counters FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY anc_booking_read ON cloud_emr.anc_bookings FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR') AND cloud_source_encounter_id IS NOT NULL);
CREATE POLICY anc_booking_insert ON cloud_emr.anc_bookings FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR') AND status='ACTIVE' AND cloud_source_encounter_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.encounters e WHERE e.hospital_id=anc_bookings.hospital_id AND e.id=anc_bookings.cloud_source_encounter_id AND e."patientId"=anc_bookings."patientId" AND e."doctorId"=anc_bookings."bookingOfficerId" AND e.status='DRAFT'));
CREATE POLICY anc_followup_read ON cloud_emr.anc_followup_visits FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_followup_visits.hospital_id AND b.id=anc_followup_visits."bookingId" AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_followup_insert ON cloud_emr.anc_followup_visits FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "seenById"=cloud_core.clinical_actor('DOCTOR') AND cloud_request_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_followup_visits.hospital_id AND b.id=anc_followup_visits."bookingId" AND b.status='ACTIVE' AND b."bookingOfficerId"=anc_followup_visits."seenById"));
CREATE POLICY anc_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('ANC_BOOKED','ANC_FOLLOWUP_RECORDED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.book_anc(p_enc text,p_gravida int,p_para int,p_losses int,p_living int,p_lmp date,p_edd date,p_ega text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); patient text; bid text:=gen_random_uuid()::text; yr int:=extract(year FROM now() AT TIME ZONE 'Africa/Lagos'); seq int; num text; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_gravida IS NULL OR p_gravida NOT BETWEEN 1 AND 100 OR p_para IS NULL OR p_para NOT BETWEEN 0 AND 100 OR p_losses IS NULL OR p_losses NOT BETWEEN 0 AND 100 OR p_living IS NULL OR p_living NOT BETWEEN 0 AND 200 OR p_para>=p_gravida OR p_losses>=p_gravida OR p_lmp>today OR (p_lmp IS NOT NULL AND p_edd IS NOT NULL AND p_edd<=p_lmp) OR (p_ega IS NOT NULL AND length(trim(p_ega)) NOT BETWEEN 1 AND 100) THEN RAISE EXCEPTION 'Invalid booking fields' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,actor);
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-patient:'||patient,0));
 INSERT INTO cloud_core.anc_counters(hospital_id,year,last_number) VALUES(tenant,yr,1) ON CONFLICT(hospital_id,year) DO UPDATE SET last_number=anc_counters.last_number+1 RETURNING last_number INTO seq;
 num:='ANC/'||yr::text||'/'||lpad(seq::text,greatest(4,length(seq::text)),'0');
 INSERT INTO cloud_emr.anc_bookings(hospital_id,id,"patientId","ancNumber",gravida,para,miscarriages,"livingChildren",lmp,edd,"egaAtBooking","bookingOfficerId","updatedAt",cloud_source_encounter_id)
 VALUES(tenant,bid,patient,num,p_gravida,p_para,p_losses,p_living,p_lmp::timestamp,p_edd::timestamp,p_ega,actor,now() AT TIME ZONE 'UTC',p_enc);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ANC_BOOKED','AncBooking',bid);
 RETURN jsonb_build_object('id',bid,'ancNumber',num,'patientId',patient,'status','ACTIVE');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.book_anc(text,int,int,int,int,date,date,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.book_anc(text,int,int,int,int,date,date,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.add_anc_followup(p_booking text,p_data jsonb,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); vid text:=gen_random_uuid()::text; seq int; k text; next_date date;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR jsonb_typeof(p_data) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid followup' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_data) x WHERE x NOT IN ('gestationalAgeDays','gestationalAgeByScanDays','fundalHeightCm','lie','presentationPosition','presentationOther','descent','fetalHeartSounds','bpMmhg','weightKg','oedema','urineProtein','urineSugar','pcv','vaginalExamination','presentingComplaint','historyOfPresentingComplaint','managementPlan','remarks','nextAppointmentDate')) THEN RAISE EXCEPTION 'Unexpected field' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_data->'managementPlan') IS DISTINCT FROM 'string' OR length(trim(p_data->>'managementPlan')) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Management plan required' USING ERRCODE='22023'; END IF;
 FOR k IN SELECT jsonb_object_keys(p_data) LOOP
  IF jsonb_typeof(p_data->k)='null' THEN CONTINUE; END IF;
  IF k IN ('gestationalAgeDays','gestationalAgeByScanDays','fundalHeightCm','weightKg') THEN
   IF jsonb_typeof(p_data->k)<>'number' THEN RAISE EXCEPTION 'Invalid numeric field' USING ERRCODE='22023'; END IF;
   IF k IN ('gestationalAgeDays','gestationalAgeByScanDays') AND ((p_data->>k)::numeric NOT BETWEEN 0 AND 350 OR (p_data->>k)::numeric<>trunc((p_data->>k)::numeric)) THEN RAISE EXCEPTION 'Invalid gestational age' USING ERRCODE='22023'; END IF;
   IF k='fundalHeightCm' AND (p_data->>k)::numeric NOT BETWEEN 0 AND 100 OR k='weightKg' AND (p_data->>k)::numeric NOT BETWEEN 0.1 AND 500 THEN RAISE EXCEPTION 'Invalid measurement' USING ERRCODE='22023'; END IF;
  ELSIF jsonb_typeof(p_data->k)<>'string' OR length(p_data->>k)>12000 THEN RAISE EXCEPTION 'Invalid text' USING ERRCODE='22023'; END IF;
 END LOOP;
 IF p_data->>'nextAppointmentDate' IS NOT NULL THEN
  IF (p_data->>'nextAppointmentDate') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Date required' USING ERRCODE='22023'; END IF;
  next_date:=(p_data->>'nextAppointmentDate')::date;
  IF next_date<(now() AT TIME ZONE 'Africa/Lagos')::date THEN RAISE EXCEPTION 'Followup date is past' USING ERRCODE='22023'; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||p_booking,0));
 PERFORM 1 FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND status='ACTIVE' AND "bookingOfficerId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned ANC booking not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(max("visitNumber"),0)+1 INTO seq FROM cloud_emr.anc_followup_visits WHERE hospital_id=tenant AND "bookingId"=p_booking;
 INSERT INTO cloud_emr.anc_followup_visits(hospital_id,id,"bookingId","visitNumber","gestationalAgeDays","gestationalAgeByScanDays","fundalHeightCm",lie,"presentationPosition","presentationOther",descent,"fetalHeartSounds","bpMmhg","weightKg",oedema,"urineProtein","urineSugar",pcv,"vaginalExamination","presentingComplaint","historyOfPresentingComplaint","managementPlan",remarks,"nextAppointmentDate","seenById",cloud_request_id)
 VALUES(tenant,vid,p_booking,seq,(p_data->>'gestationalAgeDays')::int,(p_data->>'gestationalAgeByScanDays')::int,(p_data->>'fundalHeightCm')::float8,p_data->>'lie',p_data->>'presentationPosition',p_data->>'presentationOther',p_data->>'descent',p_data->>'fetalHeartSounds',p_data->>'bpMmhg',(p_data->>'weightKg')::float8,p_data->>'oedema',p_data->>'urineProtein',p_data->>'urineSugar',p_data->>'pcv',p_data->>'vaginalExamination',p_data->>'presentingComplaint',p_data->>'historyOfPresentingComplaint',p_data->>'managementPlan',p_data->>'remarks',next_date::timestamp,actor,p_request);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ANC_FOLLOWUP_RECORDED','AncFollowupVisit',vid);
 RETURN jsonb_build_object('id',vid,'bookingId',p_booking,'visitNumber',seq);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.add_anc_followup(text,jsonb,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.add_anc_followup(text,jsonb,uuid) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_anc(p_booking text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); b jsonb; visits jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('id',id,'patientId',"patientId",'ancNumber',"ancNumber",'bookingDate',"bookingDate",'gravida',gravida,'para',para,'miscarriages',miscarriages,'livingChildren',"livingChildren",'lmp',lmp,'edd',edd,'egaAtBooking',"egaAtBooking",'status',status) INTO b FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND "bookingOfficerId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned booking not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)-'hospital_id'-'cloud_request_id' ORDER BY q."visitNumber"),'[]'::jsonb) INTO visits FROM (SELECT * FROM cloud_emr.anc_followup_visits WHERE hospital_id=tenant AND "bookingId"=p_booking AND cloud_request_id IS NOT NULL ORDER BY "visitNumber" DESC LIMIT 100) q;
 RETURN jsonb_build_object('booking',b,'visits',visits);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_anc(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_anc(text) TO zak_cloud_runtime;
COMMIT;
