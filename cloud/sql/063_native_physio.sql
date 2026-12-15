BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.physio_actor() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities a ON a.id=l.identity_id
 JOIN cloud_core.sessions s ON s.identity_id=a.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.hospitals h ON h.id=l.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND a.active AND m.active AND s.revoked_at IS NULL AND s.expires_at>now() AND u."isActive"
 AND h.status IN ('ACTIVE','SUSPENDED') AND m.role='STAFF' AND u.role='PHYSIOTHERAPIST'
$$;
REVOKE ALL ON FUNCTION cloud_core.physio_actor() FROM PUBLIC;

CREATE POLICY physio_doctor_staff_read ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND role='PHYSIOTHERAPIST' AND "isActive" AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE TABLE cloud_emr.cloud_physio_referrals(
 hospital_id uuid NOT NULL,id text NOT NULL,patient_id text NOT NULL,encounter_id text NOT NULL,doctor_id text NOT NULL,therapist_id text NOT NULL,request_id uuid NOT NULL,
 goals text NOT NULL,precautions text NOT NULL,valid_until date NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,request_id),UNIQUE(hospital_id,encounter_id),UNIQUE(hospital_id,id,patient_id,encounter_id,therapist_id),
 FOREIGN KEY(hospital_id,encounter_id,patient_id) REFERENCES cloud_emr.encounters(hospital_id,id,"patientId"),
 FOREIGN KEY(hospital_id,doctor_id) REFERENCES cloud_emr.users(hospital_id,id),FOREIGN KEY(hospital_id,therapist_id) REFERENCES cloud_emr.users(hospital_id,id)
);
ALTER TABLE cloud_emr.cloud_physio_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_physio_referrals FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_physio_referrals FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY physio_referral_read ON cloud_emr.cloud_physio_referrals FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (doctor_id=cloud_core.clinical_actor('DOCTOR') OR therapist_id=cloud_core.physio_actor()));
CREATE POLICY physio_referral_insert ON cloud_emr.cloud_physio_referrals FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND doctor_id=cloud_core.clinical_actor('DOCTOR'));
ALTER TABLE cloud_emr.physio_sessions ADD COLUMN cloud_referral_id text,ADD COLUMN cloud_request_id uuid;
ALTER TABLE cloud_emr.physio_sessions ADD FOREIGN KEY(hospital_id,cloud_referral_id,"patientId","encounterId","therapistId") REFERENCES cloud_emr.cloud_physio_referrals(hospital_id,id,patient_id,encounter_id,therapist_id);
ALTER TABLE cloud_emr.physio_sessions ADD CHECK(cloud_referral_id IS NULL OR (cloud_request_id IS NOT NULL AND "encounterId" IS NOT NULL AND "admissionId" IS NULL AND "createdById"="therapistId" AND ("painScore" IS NULL OR "painScore" BETWEEN 0 AND 10) AND "mobilityScore" IS NULL));
CREATE UNIQUE INDEX cloud_physio_session_request ON cloud_emr.physio_sessions(hospital_id,cloud_request_id) WHERE cloud_request_id IS NOT NULL;
CREATE POLICY physio_session_read ON cloud_emr.physio_sessions FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_referral_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_physio_referrals r WHERE r.hospital_id=physio_sessions.hospital_id AND r.id=physio_sessions.cloud_referral_id));
CREATE POLICY physio_session_insert ON cloud_emr.physio_sessions FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "therapistId"=cloud_core.physio_actor() AND cloud_referral_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.cloud_physio_referrals r WHERE r.hospital_id=physio_sessions.hospital_id AND r.id=physio_sessions.cloud_referral_id AND r.therapist_id=physio_sessions."therapistId"));
CREATE POLICY physio_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "entityId" IS NOT NULL AND ((action='PHYSIO_REFERRAL_CREATED' AND "userId"=cloud_core.clinical_actor('DOCTOR')) OR (action='PHYSIO_SESSION_RECORDED' AND "userId"=cloud_core.physio_actor())));
CREATE FUNCTION cloud_emr.refer_native_physio(p_enc text,p_therapist text,p_data jsonb,p_until date,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); patient text; rid text:=gen_random_uuid()::text;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned doctor required' USING ERRCODE='42501'; END IF;
 IF p_req IS NULL OR p_until IS NULL OR p_until<(now() AT TIME ZONE 'Africa/Lagos')::date OR p_until>(now() AT TIME ZONE 'Africa/Lagos')::date+365 OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['goals','precautions']) OR NOT cloud_core.rehearsal_text(p_data,'goals',12000) OR NOT cloud_core.rehearsal_text(p_data,'precautions',4000) THEN RAISE EXCEPTION 'Explicit referral and period required' USING ERRCODE='22023'; END IF;
 patient:=cloud_emr.order_patient(p_enc,doc);
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.users WHERE hospital_id=tenant AND id=p_therapist AND role='PHYSIOTHERAPIST' AND "isActive") THEN RAISE EXCEPTION 'Active therapist not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.cloud_physio_referrals(hospital_id,id,patient_id,encounter_id,doctor_id,therapist_id,request_id,goals,precautions,valid_until) VALUES(tenant,rid,patient,p_enc,doc,p_therapist,p_req,p_data->>'goals',p_data->>'precautions',p_until);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'PHYSIO_REFERRAL_CREATED','CloudPhysioReferral',rid);
 RETURN jsonb_build_object('id',rid,'patientId',patient,'therapistId',p_therapist,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.record_native_physio_session(p_ref text,p_data jsonb,p_at timestamptz,p_req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.physio_actor(); r cloud_emr.cloud_physio_referrals%ROWTYPE; sid text:=gen_random_uuid()::text; pain int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Assigned physiotherapist required' USING ERRCODE='42501'; END IF;
 IF p_req IS NULL OR p_at IS NULL OR NOT isfinite(p_at) OR p_at>clock_timestamp() OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['exercises','progress','painScore']) OR NOT cloud_core.rehearsal_text(p_data,'exercises',12000) OR NOT cloud_core.rehearsal_text(p_data,'progress',12000) THEN RAISE EXCEPTION 'Explicit session documentation required' USING ERRCODE='22023'; END IF;
 IF p_data->'painScore'<>'null'::jsonb THEN
  IF jsonb_typeof(p_data->'painScore') IS DISTINCT FROM 'number' OR (p_data->>'painScore') !~ '^(10|[0-9])$' THEN RAISE EXCEPTION 'Pain score 0–10 or null required' USING ERRCODE='22023'; END IF;
  pain:=(p_data->>'painScore')::int;
 END IF;
 SELECT * INTO r FROM cloud_emr.cloud_physio_referrals WHERE hospital_id=tenant AND id=p_ref AND therapist_id=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned referral not found' USING ERRCODE='P0002'; END IF;
 IF p_at<r.created_at OR (p_at AT TIME ZONE 'Africa/Lagos')::date>r.valid_until THEN RAISE EXCEPTION 'Session outside referral period' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.physio_sessions(hospital_id,id,"patientId","encounterId","therapistId","createdById","sessionDate","exercisesPrescribed","painScore","progressNotes",cloud_referral_id,cloud_request_id) VALUES(tenant,sid,r.patient_id,r.encounter_id,actor,actor,p_at AT TIME ZONE 'UTC',p_data->>'exercises',pain,p_data->>'progress',r.id,p_req);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'PHYSIO_SESSION_RECORDED','PhysioSession',sid);
 RETURN jsonb_build_object('id',sid,'referralId',r.id,'patientId',r.patient_id);
END $$;
CREATE FUNCTION cloud_emr.read_native_physio(p_ref text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); r jsonb; v jsonb;
BEGIN
 IF cloud_core.physio_actor() IS NULL AND cloud_core.clinical_actor('DOCTOR') IS NULL THEN RAISE EXCEPTION 'Clinician required' USING ERRCODE='42501'; END IF;
 SELECT to_jsonb(q)-'hospital_id' INTO r FROM cloud_emr.cloud_physio_referrals q WHERE hospital_id=tenant AND id=p_ref;
 IF NOT FOUND THEN RAISE EXCEPTION 'Referral not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)-'hospital_id' ORDER BY "sessionDate",id),'[]'::jsonb) INTO v FROM cloud_emr.physio_sessions q WHERE hospital_id=tenant AND cloud_referral_id=p_ref;
 RETURN jsonb_build_object('referral',r,'sessions',v);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.refer_native_physio(text,text,jsonb,date,uuid),cloud_emr.record_native_physio_session(text,jsonb,timestamptz,uuid),cloud_emr.read_native_physio(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.refer_native_physio(text,text,jsonb,date,uuid),cloud_emr.record_native_physio_session(text,jsonb,timestamptz,uuid),cloud_emr.read_native_physio(text) TO zak_cloud_runtime;
COMMIT;
