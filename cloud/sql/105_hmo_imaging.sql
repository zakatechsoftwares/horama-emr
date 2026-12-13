BEGIN;
ALTER TABLE cloud_emr.investigations ADD COLUMN cloud_imaging_started_at timestamp;
SET LOCAL ROLE zak_cloud_owner;
DO $$
DECLARE s text; needle text:=$field$SET status='IN_PROGRESS',"techId"=rad,$field$;
BEGIN
 SELECT pg_get_functiondef('cloud_emr.radiology(text,jsonb,uuid)'::regprocedure) INTO s;
 IF (length(s)-length(replace(s,needle,'')))/length(needle)<>1 THEN RAISE EXCEPTION 'Radiology start definition changed';END IF;
 EXECUTE replace(s,needle,$field$SET status='IN_PROGRESS',"techId"=rad,cloud_imaging_started_at=now_utc,$field$);
END $$;
ALTER POLICY hmo_lab_release_read ON cloud_emr.cloud_hmo_lab_releases USING (
 hospital_id=cloud_core.context_hospital() AND (
 doctor_id=cloud_core.clinical_actor('DOCTOR') OR cloud_core.lab_actor('LAB') IS NOT NULL OR cloud_core.hmo_admin() IS NOT NULL
 OR ((cloud_core.radiology_scope(hospital_id) OR cloud_core.ingest_scope(hospital_id)) AND cloud_emr.is_imaging_service(service_id))));
CREATE POLICY hmo_imaging_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(
 hospital_id=cloud_core.context_hospital() AND category IN ('RADIOLOGY','ULTRASOUND') AND cloud_core.hmo_admin() IS NOT NULL);
CREATE OR REPLACE FUNCTION cloud_emr.issue_hmo_lab_invoice(p_investigation text,p_enrolment text,p_auth text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); r cloud_emr.cloud_hmo_lab_releases%ROWTYPE; i cloud_emr.investigations%ROWTYPE; e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; a cloud_emr.hmo_authorizations%ROWTYPE; plan_auth boolean; service_day date; service_time timestamp; imaging boolean; label text; iid text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit invoice confirmation required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT * INTO r FROM cloud_emr.cloud_hmo_lab_releases WHERE hospital_id=tenant AND investigation_id=p_investigation;
 IF NOT FOUND THEN RAISE EXCEPTION 'Released investigation not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':lab:'||p_investigation,0));
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_lab_bills WHERE hospital_id=tenant AND investigation_id=p_investigation) THEN RAISE EXCEPTION 'Investigation already billed' USING ERRCODE='23505'; END IF;
 SELECT * INTO i FROM cloud_emr.investigations WHERE hospital_id=tenant AND id=r.investigation_id AND status='COMPLETED' AND "reviewedByScientist" AND cloud_verified_at IS NOT NULL;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=r.encounter_id AND status='LOCKED' AND cloud_lab_reviewed_at IS NOT NULL) THEN RAISE EXCEPTION 'Verified result and completed review required' USING ERRCODE='23505'; END IF;
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment AND patient_id=r.patient_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching enrolment not found' USING ERRCODE='P0002'; END IF;
 imaging:=cloud_emr.is_imaging_service(r.service_id);
 service_time:=CASE WHEN imaging THEN i.cloud_imaging_started_at ELSE i."specimenCollectedAt" END;
 IF service_time IS NULL THEN RAISE EXCEPTION 'Recorded specimen or imaging start required' USING ERRCODE='23505';END IF;
 service_day:=(service_time AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date;
 IF service_day<>(now() AT TIME ZONE 'Africa/Lagos')::date OR NOT cloud_core.current_hmo_eligibility(e.id) OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=tenant AND v.enrolment_id=e.id AND v.seq=(SELECT max(seq) FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id) AND v.decision='VERIFIED' AND v.recorded_at<=service_time AT TIME ZONE 'UTC' AND v.valid_until>=service_day) THEN RAISE EXCEPTION 'Prior eligibility and same-day service required' USING ERRCODE='23505'; END IF;
 SELECT * INTO t FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=e.plan_id AND service_id=r.service_id AND service_day BETWEEN effective_from AND effective_until AND covered_amount>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible tariff required' USING ERRCODE='23505'; END IF;
 SELECT authorization_required INTO plan_auth FROM cloud_emr.cloud_hmo_plans WHERE hospital_id=tenant AND id=e.plan_id AND active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active plan required' USING ERRCODE='23505'; END IF;
 IF plan_auth OR t.authorization_required OR p_auth IS NOT NULL THEN
  SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=p_auth AND cloud_enrolment_id=e.id AND "patientId"=e.patient_id AND "hmoCompanyId"=e.company_id AND cloud_plan_id=e.plan_id AND "serviceId"=r.service_id AND status='APPROVED' AND "authorizedAt"<=service_time AND "expiresAt">=service_time AND "revokedAt" IS NULL AND "verificationCode" IS NOT NULL;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND authorization_id=p_auth) THEN RAISE EXCEPTION 'Unused prior authorization required' USING ERRCODE='23505'; END IF;
 END IF;
 SELECT name INTO label FROM cloud_emr.services WHERE hospital_id=tenant AND id=r.service_id AND "isActive" AND category IN ('LABORATORY','INVESTIGATION','RADIOLOGY','ULTRASOUND');
 IF NOT FOUND THEN RAISE EXCEPTION 'Active laboratory service required' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",cloud_hmo_lab_investigation_id,status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-HMO-LAB-'||iid,r.patient_id,r.investigation_id,'ISSUED','INSURANCE',t.gross_amount,t.gross_amount,t.gross_amount,'CLOUD_HMO_RECONCILED',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId","hmoAuthorizationId",description,quantity,"unitPrice","totalPrice","approvalStatus",cloud_investigation_id) VALUES(tenant,gen_random_uuid()::text,iid,r.service_id,a.id,label,1,t.gross_amount,t.gross_amount,'APPROVED',r.investigation_id);
 INSERT INTO cloud_emr.cloud_hmo_lab_bills(hospital_id,investigation_id,encounter_id,invoice_id,patient_id,service_id,enrolment_id,company_id,plan_id,tariff_id,authorization_id,service_time,gross,covered,copay,issued_by) VALUES(tenant,r.investigation_id,r.encounter_id,iid,r.patient_id,r.service_id,e.id,e.company_id,e.plan_id,t.id,a.id,service_time,t.gross_amount,t.covered_amount,t.copay_amount,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_LAB_INVOICE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('invoiceId',iid,'gross',t.gross_amount::text,'copay',t.copay_amount::text,'covered',t.covered_amount::text,'status','ISSUED','clinicalGate',false);
END $$;
COMMIT;
