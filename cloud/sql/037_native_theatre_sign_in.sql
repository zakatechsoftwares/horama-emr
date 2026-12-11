-- Native sign-in candidate. No induction, incision, or surgical clearance.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_theatre_consent_review(
 hospital_id uuid NOT NULL,case_id text NOT NULL,consent_id text NOT NULL,reviewer_id text NOT NULL,paper_reference text NOT NULL,notes text NOT NULL,reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,case_id),
 FOREIGN KEY(hospital_id,case_id) REFERENCES cloud_emr.theater_cases(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,consent_id) REFERENCES cloud_emr.procedure_consents(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,reviewer_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 CHECK(length(trim(paper_reference)) BETWEEN 1 AND 250 AND length(trim(notes)) BETWEEN 1 AND 4000)
);
ALTER TABLE cloud_emr.cloud_theatre_consent_review ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_theatre_consent_review FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_theatre_consent_review FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY native_review_read ON cloud_emr.cloud_theatre_consent_review FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=cloud_theatre_consent_review.hospital_id AND c.id=cloud_theatre_consent_review.case_id AND (c."surgeonId"=cloud_core.clinical_actor('DOCTOR') OR c."anaesthetistId"=cloud_core.clinical_actor('DOCTOR'))));
CREATE POLICY native_review_insert ON cloud_emr.cloud_theatre_consent_review FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND reviewer_id=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c JOIN cloud_emr.procedure_consents p ON p.hospital_id=c.hospital_id AND p.cloud_case_id=c.id WHERE c.hospital_id=cloud_theatre_consent_review.hospital_id AND c.id=cloud_theatre_consent_review.case_id AND p.id=cloud_theatre_consent_review.consent_id AND c.status='SCHEDULED' AND c."anaesthetistId"=reviewer_id AND c."surgeonId"<>reviewer_id));
CREATE POLICY native_signin_update ON cloud_emr.theater_cases FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_booking_request IS NOT NULL AND status='SCHEDULED' AND "surgeonId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='CHECKED_IN' AND "signInConfirmedById"=cloud_core.clinical_actor('DOCTOR') AND "surgeonId"="signInConfirmedById" AND "signInConfirmedAt" IS NOT NULL AND "signInData" IS NOT NULL AND "timeOutConfirmedAt" IS NULL AND "operationNoteId" IS NULL);
CREATE POLICY native_checklist_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND action IN ('THEATRE_CONSENT_REVIEWED','THEATRE_NATIVE_SIGN_IN','THEATRE_CONSENT_WITHDRAWAL_REPORTED','THEATRE_PREINDUCTION_ABORT') AND entity='TheaterCase' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.review_theatre_paper_consent(p_case text,p_reference text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; cid text; decision_value text; ref_value text;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'ANAESTHETIST') THEN RAISE EXCEPTION 'Configured anaesthetist required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Paper reference and independent review notes required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "anaesthetistId"=doc AND "surgeonId"<>doc AND status='SCHEDULED' AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned scheduled case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT p.id,e.decision,e.evidence_reference INTO cid,decision_value,ref_value FROM cloud_emr.procedure_consents p JOIN cloud_emr.cloud_consent_events e ON e.hospital_id=p.hospital_id AND e.consent_id=p.id JOIN cloud_emr.theater_cases t ON t.hospital_id=p.hospital_id AND t.id=p.cloud_case_id WHERE p.hospital_id=tenant AND p.cloud_case_id=c.id AND t.status='SCHEDULED' ORDER BY e.seq DESC LIMIT 1;
 IF decision_value IS DISTINCT FROM 'PAPER_VERIFIED' OR p_reference IS DISTINCT FROM ref_value THEN RAISE EXCEPTION 'Current matching paper attestation required' USING ERRCODE='23505'; END IF;
 PERFORM 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=tenant AND a."theaterCaseId"=c.id AND a.status='PREOP' AND a."anaesthesiaStartTime" IS NULL AND a."anaesthetistId"=doc;
 IF NOT FOUND THEN RAISE EXCEPTION 'Preop record required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_theatre_consent_review(hospital_id,case_id,consent_id,reviewer_id,paper_reference,notes) VALUES(tenant,c.id,cid,doc,p_reference,p_notes);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_CONSENT_REVIEWED','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'paperReviewRecorded',true,'clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.native_theatre_sign_in(p_case text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; n int; d jsonb:=p_data; decision_value text; cid text; ref_value text;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(d,ARRAY['identitySiteProcedureConsent','siteMarking','anaesthesiaSafetyAndOximetry','allergyReview','airwayAspirationReview','bloodLossRiskReview','notes']) OR NOT cloud_core.rehearsal_text(d,'notes',4000) OR EXISTS(SELECT 1 FROM jsonb_each(d) j WHERE j.key<>'notes' AND j.value<>'true'::jsonb) THEN RAISE EXCEPTION 'All six explicit sign-in attestations and notes required; document any applicable exceptions in notes' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=tenant AND a.id=c."admissionId" AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL) THEN RAISE EXCEPTION 'Active admission required' USING ERRCODE='23505'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=tenant AND a."theaterCaseId"=c.id AND a.status='PREOP' AND a."anaesthesiaStartTime" IS NULL AND a.cloud_preop_assessed_at IS NOT NULL) THEN RAISE EXCEPTION 'Preop assessment required' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_rehearsal r WHERE r.hospital_id=tenant AND r.case_id=c.id) THEN RAISE EXCEPTION 'Rehearsal case cannot enter native workflow' USING ERRCODE='23505'; END IF;
 SELECT p.id,e.decision,e.evidence_reference INTO cid,decision_value,ref_value FROM cloud_emr.procedure_consents p JOIN cloud_emr.cloud_consent_events e ON e.hospital_id=p.hospital_id AND e.consent_id=p.id WHERE p.hospital_id=tenant AND p.cloud_case_id=c.id ORDER BY e.seq DESC LIMIT 1;
 IF decision_value IS DISTINCT FROM 'PAPER_VERIFIED' OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_theatre_consent_review r WHERE r.hospital_id=tenant AND r.case_id=c.id AND r.consent_id=cid AND r.paper_reference=ref_value AND r.reviewer_id=c."anaesthetistId" AND r.reviewer_id<>doc) THEN RAISE EXCEPTION 'Current independently reviewed paper attestation required' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.theater_cases SET status='CHECKED_IN',"signInData"=d,"signInConfirmedById"=doc,"signInConfirmedAt"=clock_timestamp() AT TIME ZONE 'UTC',"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=c.id AND status='SCHEDULED' AND "signInConfirmedAt" IS NULL AND "timeOutConfirmedAt" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Sign-in stage conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_NATIVE_SIGN_IN','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'status','CHECKED_IN','clinicalClearanceGranted',false,'inductionEnabled',false);
END $$;
-- Team may report withdrawal after check-in. Existing append-only decision history remains authoritative.
CREATE POLICY native_team_consent_read ON cloud_emr.procedure_consents FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_case_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=procedure_consents.hospital_id AND c.id=procedure_consents.cloud_case_id AND (c."scrubNurseId"=cloud_core.clinical_actor('NURSE') OR c."circulatingNurseId"=cloud_core.clinical_actor('NURSE'))));
CREATE POLICY native_team_withdrawal_insert ON cloud_emr.cloud_consent_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND decision='WITHDRAWN' AND seq=2 AND actor_id=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')) AND EXISTS(SELECT 1 FROM cloud_emr.procedure_consents p JOIN cloud_emr.theater_cases c ON c.hospital_id=p.hospital_id AND c.id=p.cloud_case_id WHERE p.hospital_id=cloud_consent_events.hospital_id AND p.id=cloud_consent_events.consent_id AND c.status IN ('SCHEDULED','CHECKED_IN') AND actor_id IN (c."surgeonId",c."anaesthetistId",c."scrubNurseId",c."circulatingNurseId")));
CREATE FUNCTION cloud_emr.report_theatre_withdrawal(p_case text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=coalesce(cloud_core.clinical_actor('DOCTOR'),cloud_core.clinical_actor('NURSE')); c cloud_emr.theater_cases%ROWTYPE; cid text; prior text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Assigned clinician required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Withdrawal report required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND status IN ('SCHEDULED','CHECKED_IN') AND cloud_booking_request IS NOT NULL AND actor IN ("surgeonId","anaesthetistId","scrubNurseId","circulatingNurseId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT p.id,e.decision INTO cid,prior FROM cloud_emr.procedure_consents p JOIN cloud_emr.cloud_consent_events e ON e.hospital_id=p.hospital_id AND e.consent_id=p.id JOIN cloud_emr.theater_cases t ON t.hospital_id=p.hospital_id AND t.id=p.cloud_case_id WHERE p.hospital_id=tenant AND p.cloud_case_id=c.id AND t.status IN ('SCHEDULED','CHECKED_IN') ORDER BY e.seq DESC LIMIT 1;
 IF prior IS DISTINCT FROM 'PAPER_VERIFIED' THEN RAISE EXCEPTION 'No current paper attestation to withdraw' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_consent_events(hospital_id,consent_id,seq,decision,notes,actor_id) VALUES(tenant,cid,2,'WITHDRAWN',p_notes,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'THEATRE_CONSENT_WITHDRAWAL_REPORTED','TheaterCase',c.id);
 RETURN jsonb_build_object('caseId',c.id,'decision','WITHDRAWN','clinicalClearanceGranted',false,'inductionEnabled',false);
END $$;
-- Pre-induction abort releases resources and hold, preserving recorded sign-in and withdrawal.
CREATE OR REPLACE FUNCTION cloud_core.sync_theatre_hold() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 IF NEW.cloud_booking_request IS NOT NULL AND NEW."admissionId" IS NOT NULL THEN
  IF TG_OP='INSERT' AND NEW.status='SCHEDULED' THEN
   INSERT INTO cloud_core.theatre_admission_holds(hospital_id,case_id,admission_id) VALUES(NEW.hospital_id,NEW.id,NEW."admissionId");
  ELSIF TG_OP='UPDATE' AND NEW.status='CANCELLED' AND OLD.status IN ('SCHEDULED','CHECKED_IN') THEN
   DELETE FROM cloud_core.theatre_admission_holds WHERE hospital_id=NEW.hospital_id AND case_id=NEW.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Missing theatre hold' USING ERRCODE='23505'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE POLICY native_abort_update ON cloud_emr.theater_cases FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='CHECKED_IN' AND "surgeonId"=cloud_core.clinical_actor('DOCTOR') AND cloud_booking_request IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='CANCELLED' AND cloud_cancelled_by=cloud_core.clinical_actor('DOCTOR') AND "surgeonId"=cloud_cancelled_by AND cloud_cancelled_at IS NOT NULL AND "cancelReason" IS NOT NULL);
CREATE FUNCTION cloud_emr.abort_theatre_preinduction(p_case text,p_reason text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; n int;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Explicit preinduction abort confirmation and reason required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':theatre-schedule',0));
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.anaesthesia_records a WHERE a.hospital_id=tenant AND a."theaterCaseId"=c.id AND a.status='PREOP' AND a."anaesthesiaStartTime" IS NULL AND a."inductionTime" IS NULL) THEN RAISE EXCEPTION 'No eligible preinduction record' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.theater_cases SET status='CANCELLED',"cancelReason"=p_reason,cloud_cancelled_at=clock_timestamp(),cloud_cancelled_by=doc,"updatedAt"=clock_timestamp() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_case AND status='CHECKED_IN' AND "signInConfirmedAt" IS NOT NULL AND "timeOutConfirmedAt" IS NULL AND "operationNoteId" IS NULL AND "billingInvoiceLineId" IS NULL AND "autoOrderedServiceId" IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Preinduction abort stage conflict' USING ERRCODE='23505'; END IF;
 DELETE FROM cloud_emr.cloud_theatre_slots WHERE hospital_id=tenant AND case_id=p_case;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>5 THEN RAISE EXCEPTION 'Incomplete resource reconciliation' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_PREINDUCTION_ABORT','TheaterCase',p_case);
 RETURN jsonb_build_object('caseId',p_case,'status','CANCELLED','releasedSlots',n,'clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.review_theatre_paper_consent(text,text,text),cloud_emr.native_theatre_sign_in(text,jsonb),cloud_emr.report_theatre_withdrawal(text,text),cloud_emr.abort_theatre_preinduction(text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.review_theatre_paper_consent(text,text,text),cloud_emr.native_theatre_sign_in(text,jsonb),cloud_emr.report_theatre_withdrawal(text,text),cloud_emr.abort_theatre_preinduction(text,text,boolean) TO zak_cloud_runtime;
COMMIT;
