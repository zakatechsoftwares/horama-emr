-- Isolated elective case-linked consent documentation. No clearance or checklist transition.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.theater_cases ADD UNIQUE(hospital_id,id,"patientId","admissionId","encounterId");
ALTER TABLE cloud_emr.procedure_consents ADD COLUMN cloud_case_id text;
ALTER TABLE cloud_emr.procedure_consents ADD CONSTRAINT cloud_consent_case_link CHECK(cloud_case_id IS NULL OR ("admissionId" IS NOT NULL AND "encounterId" IS NOT NULL AND NOT "consentGiven" AND "captureMethod"='UNSIGNED'));
ALTER TABLE cloud_emr.procedure_consents ADD FOREIGN KEY(hospital_id,cloud_case_id,"patientId","admissionId","encounterId") REFERENCES cloud_emr.theater_cases(hospital_id,id,"patientId","admissionId","encounterId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_consent_per_case ON cloud_emr.procedure_consents(hospital_id,cloud_case_id) WHERE cloud_case_id IS NOT NULL;
CREATE POLICY cloud_consent_read ON cloud_emr.procedure_consents FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_case_id IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=procedure_consents.hospital_id AND c.id=procedure_consents.cloud_case_id AND c."surgeonId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY cloud_consent_insert ON cloud_emr.procedure_consents FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_case_id IS NOT NULL AND "createdById"=cloud_core.clinical_actor('DOCTOR') AND NOT "consentGiven" AND "captureMethod"='UNSIGNED' AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=procedure_consents.hospital_id AND c.id=procedure_consents.cloud_case_id AND c."surgeonId"=cloud_core.clinical_actor('DOCTOR') AND c.status='SCHEDULED' AND c."procedureName"=procedure_consents."procedureName"));
CREATE TABLE cloud_emr.cloud_consent_events(
 hospital_id uuid NOT NULL, consent_id text NOT NULL, seq integer NOT NULL CHECK(seq IN (1,2)), decision text NOT NULL CHECK(decision IN ('PAPER_VERIFIED','DECLINED','WITHDRAWN')), evidence_reference text, notes text NOT NULL CHECK(length(trim(notes)) BETWEEN 1 AND 4000), actor_id text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,consent_id,seq),
 FOREIGN KEY(hospital_id,consent_id) REFERENCES cloud_emr.procedure_consents(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 CHECK((seq=1 AND decision IN ('PAPER_VERIFIED','DECLINED')) OR (seq=2 AND decision='WITHDRAWN')),
 CHECK((decision='PAPER_VERIFIED' AND evidence_reference IS NOT NULL AND length(trim(evidence_reference)) BETWEEN 1 AND 250) OR (decision<>'PAPER_VERIFIED' AND evidence_reference IS NULL))
);
ALTER TABLE cloud_emr.cloud_consent_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_consent_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_consent_events FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY cloud_consent_event_read ON cloud_emr.cloud_consent_events FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.procedure_consents p WHERE p.hospital_id=cloud_consent_events.hospital_id AND p.id=cloud_consent_events.consent_id));
CREATE POLICY cloud_consent_event_insert ON cloud_emr.cloud_consent_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.procedure_consents p JOIN cloud_emr.theater_cases c ON c.hospital_id=p.hospital_id AND c.id=p.cloud_case_id WHERE p.hospital_id=cloud_consent_events.hospital_id AND p.id=cloud_consent_events.consent_id AND c."surgeonId"=actor_id AND c.status='SCHEDULED'));
CREATE POLICY cloud_consent_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('THEATRE_CONSENT_DRAFT','THEATRE_CONSENT_DECISION') AND entity='ProcedureConsent' AND "entityId" IS NOT NULL);
-- Shared admission lock follows the previous theatre booking and discharge conventions.
CREATE FUNCTION cloud_core.consent_case(p_case text) RETURNS cloud_emr.theater_cases LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL AND status='SCHEDULED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned scheduled case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND status='SCHEDULED' AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Case changed' USING ERRCODE='23505'; END IF;
 RETURN c;
END $$;
REVOKE ALL ON FUNCTION cloud_core.consent_case(text) FROM PUBLIC;
CREATE FUNCTION cloud_emr.draft_theatre_consent(p_case text,p_details text,p_risks text,p_alternatives text,p_name text,p_witness text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE c cloud_emr.theater_cases%ROWTYPE; cid text:=gen_random_uuid()::text;
BEGIN
 c:=cloud_core.consent_case(p_case);
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=c.hospital_id AND a.id=c."admissionId" AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL) THEN RAISE EXCEPTION 'Active admission required' USING ERRCODE='P0002'; END IF;
 IF length(trim(coalesce(p_details,''))) NOT BETWEEN 1 AND 12000 OR length(trim(coalesce(p_risks,''))) NOT BETWEEN 1 AND 12000 OR length(trim(coalesce(p_alternatives,''))) NOT BETWEEN 1 AND 12000 OR length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 250 OR (p_witness IS NOT NULL AND length(trim(p_witness)) NOT BETWEEN 1 AND 250) THEN RAISE EXCEPTION 'Required consent discussion fields' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.procedure_consents(hospital_id,id,cloud_case_id,"patientId","admissionId","encounterId","procedureName","procedureDetails","risksAndComplications",alternatives,"patientName","witnessName","createdById","updatedAt")
 VALUES(c.hospital_id,cid,c.id,c."patientId",c."admissionId",c."encounterId",c."procedureName",p_details,p_risks,p_alternatives,p_name,p_witness,c."surgeonId",now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(c.hospital_id,gen_random_uuid()::text,c."surgeonId",'THEATRE_CONSENT_DRAFT','ProcedureConsent',cid);
 RETURN jsonb_build_object('id',cid,'caseId',c.id,'decision','UNSIGNED','clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.record_theatre_consent_decision(p_case text,p_decision text,p_reference text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE c cloud_emr.theater_cases%ROWTYPE; cid text; prior text; next_seq integer;
BEGIN
 c:=cloud_core.consent_case(p_case);
 IF p_decision IS NULL OR p_decision NOT IN ('PAPER_VERIFIED','DECLINED','WITHDRAWN') OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 OR (p_decision='PAPER_VERIFIED' AND length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250) OR (p_decision<>'PAPER_VERIFIED' AND p_reference IS NOT NULL) THEN RAISE EXCEPTION 'Invalid decision evidence' USING ERRCODE='22023'; END IF;
 SELECT id INTO cid FROM cloud_emr.procedure_consents WHERE hospital_id=c.hospital_id AND cloud_case_id=c.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Consent draft required' USING ERRCODE='P0002'; END IF;
 SELECT decision INTO prior FROM cloud_emr.cloud_consent_events WHERE hospital_id=c.hospital_id AND consent_id=cid ORDER BY seq DESC LIMIT 1;
 IF p_decision='WITHDRAWN' AND prior='PAPER_VERIFIED' THEN next_seq:=2;
 ELSIF prior IS NULL AND p_decision IN ('PAPER_VERIFIED','DECLINED') THEN next_seq:=1;
 ELSE RAISE EXCEPTION 'Invalid or duplicate consent decision' USING ERRCODE='23505'; END IF;
 -- Never prevent documentation of withdrawal merely because discharge is requested.
 IF p_decision='PAPER_VERIFIED' AND NOT EXISTS(SELECT 1 FROM cloud_emr.admissions a WHERE a.hospital_id=c.hospital_id AND a.id=c."admissionId" AND a.status='ACTIVE' AND a.cloud_discharge_requested_at IS NULL) THEN RAISE EXCEPTION 'Active admission required' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.cloud_consent_events(hospital_id,consent_id,seq,decision,evidence_reference,notes,actor_id) VALUES(c.hospital_id,cid,next_seq,p_decision,p_reference,p_notes,c."surgeonId");
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(c.hospital_id,gen_random_uuid()::text,c."surgeonId",'THEATRE_CONSENT_DECISION','ProcedureConsent',cid);
 RETURN jsonb_build_object('id',cid,'decision',p_decision,'clinicalClearanceGranted',false);
END $$;
CREATE FUNCTION cloud_emr.read_theatre_consent(p_case text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE c cloud_emr.theater_cases%ROWTYPE; d jsonb; events jsonb; current_decision text; cid text;
BEGIN
 c:=cloud_core.consent_case(p_case);
 SELECT id,to_jsonb(p)-'hospital_id'-'signatureImage'-'thumbprintImage'-'witnessSignatureImage' INTO cid,d FROM cloud_emr.procedure_consents p WHERE hospital_id=c.hospital_id AND cloud_case_id=c.id;
 IF NOT FOUND THEN RETURN jsonb_build_object('draft',null,'decision','NOT_RECORDED','events','[]'::jsonb,'clinicalClearanceGranted',false); END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(e)-'hospital_id' ORDER BY seq),'[]'::jsonb) INTO events FROM cloud_emr.cloud_consent_events e WHERE hospital_id=c.hospital_id AND consent_id=cid;
 SELECT decision INTO current_decision FROM cloud_emr.cloud_consent_events WHERE hospital_id=c.hospital_id AND consent_id=cid ORDER BY seq DESC LIMIT 1;
 RETURN jsonb_build_object('draft',d,'decision',coalesce(current_decision,'UNSIGNED'),'events',events,'clinicalClearanceGranted',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.draft_theatre_consent(text,text,text,text,text,text),cloud_emr.record_theatre_consent_decision(text,text,text,text),cloud_emr.read_theatre_consent(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.draft_theatre_consent(text,text,text,text,text,text),cloud_emr.record_theatre_consent_decision(text,text,text,text),cloud_emr.read_theatre_consent(text) TO zak_cloud_runtime;
COMMIT;
