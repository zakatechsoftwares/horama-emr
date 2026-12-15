-- Native elective anaesthesia start and time-out documentation candidate.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY native_review_nurse_read ON cloud_emr.cloud_theatre_consent_review FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_consent_review.hospital_id AND c.id=cloud_theatre_consent_review.case_id AND c."circulatingNurseId"=cloud_core.clinical_actor('NURSE')));
CREATE POLICY native_anaesthesia_start_update ON cloud_emr.anaesthesia_records FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='PREOP' AND "anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND "anaesthesiaStartTime" IS NULL AND cloud_preop_assessed_at IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=anaesthesia_records.hospital_id AND c.id=anaesthesia_records."theaterCaseId" AND c.status='CHECKED_IN' AND c."anaesthetistId"=cloud_core.clinical_actor('DOCTOR'))) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='IN_PROGRESS' AND "anaesthetistId"=cloud_core.clinical_actor('DOCTOR') AND "anaesthesiaStartTime" IS NOT NULL AND "inductionTime" IS NULL AND "anaesthesiaEndTime" IS NULL);
CREATE POLICY native_timeout_update ON cloud_emr.theater_cases FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='CHECKED_IN' AND "circulatingNurseId"=cloud_core.clinical_actor('NURSE') AND "signInConfirmedAt" IS NOT NULL AND cloud_booking_request IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='IN_PROGRESS' AND "timeOutConfirmedById"=cloud_core.clinical_actor('NURSE') AND "circulatingNurseId"="timeOutConfirmedById" AND "timeOutConfirmedAt" IS NOT NULL AND "timeOutData" IS NOT NULL AND "signOutConfirmedAt" IS NULL);
CREATE POLICY native_anaesthesia_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action IN ('THEATRE_ANAESTHESIA_STARTED','THEATRE_NATIVE_TIME_OUT') AND entity='TheaterCase' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_core.current_reviewed_theatre_consent(p_case text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_emr.procedure_consents p JOIN cloud_emr.cloud_theatre_consent_review r ON r.hospital_id=p.hospital_id AND r.consent_id=p.id AND r.case_id=p.cloud_case_id JOIN cloud_emr.theater_cases c ON c.hospital_id=p.hospital_id AND c.id=p.cloud_case_id JOIN LATERAL (SELECT e.decision,e.evidence_reference FROM cloud_emr.cloud_consent_events e WHERE e.hospital_id=p.hospital_id AND e.consent_id=p.id ORDER BY e.seq DESC LIMIT 1) e ON true WHERE p.hospital_id=cloud_core.context_hospital() AND c.id=p_case AND r.reviewer_id=c."anaesthetistId" AND r.reviewer_id<>c."surgeonId" AND e.decision='PAPER_VERIFIED' AND e.evidence_reference=r.paper_reference)
$$;
REVOKE ALL ON FUNCTION cloud_core.current_reviewed_theatre_consent(text) FROM PUBLIC;
ALTER TABLE cloud_emr.anaesthesia_records ADD COLUMN cloud_start_notes text;
CREATE FUNCTION cloud_emr.record_native_anaesthesia_start(p_case text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; d jsonb:=p_data; n int; tech text[]; monitors text[];
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(d,ARRAY['techniques','monitors','airway','notes','actualStartConfirmed']) OR d->'actualStartConfirmed' IS DISTINCT FROM 'true'::jsonb OR NOT cloud_core.rehearsal_text(d,'airway',500) OR NOT cloud_core.rehearsal_text(d,'notes',4000) OR jsonb_typeof(d->'techniques') IS DISTINCT FROM 'array' OR jsonb_typeof(d->'monitors') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Explicit actual start documentation required' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(d->'techniques') NOT BETWEEN 1 AND 6 OR jsonb_array_length(d->'monitors') NOT BETWEEN 1 AND 20 OR EXISTS(SELECT 1 FROM jsonb_array_elements(d->'techniques') x WHERE jsonb_typeof(x)<>'string' OR x#>>'{}' NOT IN ('GENERAL','SPINAL','EPIDURAL','REGIONAL_BLOCK','LOCAL','SEDATION')) OR EXISTS(SELECT 1 FROM jsonb_array_elements(d->'monitors') x WHERE jsonb_typeof(x)<>'string' OR length(trim(x#>>'{}')) NOT BETWEEN 1 AND 100) THEN RAISE EXCEPTION 'Invalid technique or monitor documentation' USING ERRCODE='22023'; END IF;
 SELECT array_agg(DISTINCT x) INTO tech FROM jsonb_array_elements_text(d->'techniques') x;
 SELECT array_agg(DISTINCT x) INTO monitors FROM jsonb_array_elements_text(d->'monitors') x;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "anaesthetistId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.theater_cases t WHERE t.hospital_id=tenant AND t.id=c.id AND t.status='CHECKED_IN' AND t."signInConfirmedAt" IS NOT NULL AND t."timeOutConfirmedAt" IS NULL) OR NOT cloud_core.current_reviewed_theatre_consent(c.id) THEN RAISE EXCEPTION 'Checked-in case and current reviewed consent required' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.anaesthesia_records SET status='IN_PROGRESS',"anaesthesiaTechnique"=tech,"monitorsUsed"=monitors,"airwayDetails"=d->>'airway',cloud_start_notes=d->>'notes',"anaesthesiaStartTime"=clock_timestamp() AT TIME ZONE 'UTC',"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND "theaterCaseId"=c.id AND "anaesthetistId"=doc AND status='PREOP' AND "anaesthesiaStartTime" IS NULL AND "inductionTime" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Anaesthesia documentation conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_ANAESTHESIA_STARTED','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'anaesthesiaStatus','IN_PROGRESS','caseStatus','CHECKED_IN','clinicalClearanceGranted',false,'incisionRecorded',false);
END $$;
CREATE FUNCTION cloud_emr.native_theatre_time_out(p_case text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); nurse text:=cloud_core.clinical_actor('NURSE'); c cloud_emr.theater_cases%ROWTYPE; d jsonb:=p_data; n int;
BEGIN
 IF nurse IS NULL OR NOT cloud_core.theatre_role(nurse,'CIRCULATING_NURSE') THEN RAISE EXCEPTION 'Configured circulating nurse required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(d,ARRAY['teamIntroductions','teamIdentitySiteProcedure','criticalEventsReview','antibioticReview','imagingReview','notes']) OR NOT cloud_core.rehearsal_text(d,'notes',4000) OR EXISTS(SELECT 1 FROM jsonb_each(d) j WHERE j.key<>'notes' AND j.value<>'true'::jsonb) THEN RAISE EXCEPTION 'Five team attestations and notes required; document applicable exceptions' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "circulatingNurseId"=nurse AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 IF NOT cloud_core.current_reviewed_theatre_consent(c.id) OR NOT EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=tenant AND a."theaterCaseId"=c.id AND a.status='IN_PROGRESS' AND a."anaesthesiaStartTime" IS NOT NULL AND a."anaesthesiaEndTime" IS NULL) THEN RAISE EXCEPTION 'Current reviewed consent and documented anaesthesia start required' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.theater_cases SET status='IN_PROGRESS',"timeOutData"=d,"timeOutConfirmedById"=nurse,"timeOutConfirmedAt"=clock_timestamp() AT TIME ZONE 'UTC',"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status='CHECKED_IN' AND "signInConfirmedAt" IS NOT NULL AND "timeOutConfirmedAt" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Time-out stage conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,nurse,'THEATRE_NATIVE_TIME_OUT','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'status','IN_PROGRESS','clinicalClearanceGranted',false,'incisionRecorded',false);
END $$;
-- Preserve the ability to report withdrawal during the documentation lifecycle.
DROP POLICY native_team_withdrawal_insert ON cloud_emr.cloud_consent_events;
CREATE POLICY native_team_withdrawal_insert ON cloud_emr.cloud_consent_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND decision='WITHDRAWN' AND seq=2 AND actor_id=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND EXISTS(SELECT 1 FROM cloud_emr.procedure_consents p JOIN cloud_emr.theater_cases c ON c.hospital_id=p.hospital_id AND c.id=p.cloud_case_id WHERE p.hospital_id=cloud_consent_events.hospital_id AND p.id=cloud_consent_events.consent_id AND c.status IN ('SCHEDULED','CHECKED_IN','IN_PROGRESS') AND actor_id IN (c."surgeonId",c."anaesthetistId",c."scrubNurseId",c."circulatingNurseId")));
CREATE OR REPLACE FUNCTION cloud_emr.report_theatre_withdrawal(p_case text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); c cloud_emr.theater_cases%ROWTYPE; cid text; prior text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Assigned clinician required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Withdrawal report required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND status IN ('SCHEDULED','CHECKED_IN','IN_PROGRESS') AND cloud_booking_request IS NOT NULL AND actor IN ("surgeonId","anaesthetistId","scrubNurseId","circulatingNurseId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT p.id,e.decision INTO cid,prior FROM cloud_emr.procedure_consents p JOIN cloud_emr.cloud_consent_events e ON e.hospital_id=p.hospital_id AND e.consent_id=p.id JOIN cloud_emr.theater_cases t ON t.hospital_id=p.hospital_id AND t.id=p.cloud_case_id WHERE p.hospital_id=tenant AND p.cloud_case_id=c.id AND t.status IN ('SCHEDULED','CHECKED_IN','IN_PROGRESS') ORDER BY e.seq DESC LIMIT 1;
 IF prior IS DISTINCT FROM 'PAPER_VERIFIED' THEN RAISE EXCEPTION 'No current paper attestation to withdraw' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_consent_events(hospital_id,consent_id,seq,decision,notes,actor_id) VALUES(tenant,cid,2,'WITHDRAWN',p_notes,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'THEATRE_CONSENT_WITHDRAWAL_REPORTED','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'decision','WITHDRAWN','clinicalClearanceGranted',false,'inductionEnabled',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_native_anaesthesia_start(text,jsonb),cloud_emr.native_theatre_time_out(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_native_anaesthesia_start(text,jsonb),cloud_emr.native_theatre_time_out(text,jsonb) TO zak_cloud_runtime;
COMMIT;
