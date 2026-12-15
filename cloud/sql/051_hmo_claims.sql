-- Native insurance claim from an explicitly reconciled insurance invoice only.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.invoices ADD UNIQUE(hospital_id,id,"patientId");
ALTER TABLE cloud_emr.invoice_lines ADD UNIQUE(hospital_id,id,"invoiceId");
ALTER TABLE cloud_emr.insurance_claims ADD UNIQUE(hospital_id,id,"invoiceId","hmoCompanyId");
CREATE TABLE cloud_emr.cloud_hmo_claim_snapshot(
 hospital_id uuid NOT NULL,claim_id text NOT NULL,invoice_id text NOT NULL,invoice_line_id text NOT NULL,patient_id text NOT NULL,company_id text NOT NULL,plan_id text NOT NULL,enrolment_id text NOT NULL,tariff_id text NOT NULL,service_id text NOT NULL,authorization_id text,
 service_date date NOT NULL,gross numeric(12,2) NOT NULL CHECK(gross>0),covered numeric(12,2) NOT NULL CHECK(covered>0),copay numeric(12,2) NOT NULL CHECK(copay>=0),source_reference text NOT NULL CHECK(length(trim(source_reference)) BETWEEN 1 AND 250),created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,claim_id),UNIQUE(hospital_id,invoice_id),UNIQUE(hospital_id,invoice_line_id),
 FOREIGN KEY(hospital_id,claim_id,invoice_id,company_id) REFERENCES cloud_emr.insurance_claims(hospital_id,id,"invoiceId","hmoCompanyId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,invoice_id,patient_id) REFERENCES cloud_emr.invoices(hospital_id,id,"patientId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,invoice_line_id,invoice_id) REFERENCES cloud_emr.invoice_lines(hospital_id,id,"invoiceId") ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,enrolment_id,patient_id,company_id,plan_id) REFERENCES cloud_emr.cloud_hmo_enrolments(hospital_id,id,patient_id,company_id,plan_id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,tariff_id,plan_id,company_id,service_id) REFERENCES cloud_emr.cloud_hmo_tariffs(hospital_id,id,plan_id,company_id,service_id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,authorization_id) REFERENCES cloud_emr.hmo_authorizations(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,created_by) REFERENCES cloud_emr.users(hospital_id,id),CHECK(gross=covered+copay)
);
CREATE UNIQUE INDEX cloud_hmo_auth_claim_once ON cloud_emr.cloud_hmo_claim_snapshot(hospital_id,authorization_id) WHERE authorization_id IS NOT NULL;
CREATE TABLE cloud_emr.cloud_hmo_claim_events(
 hospital_id uuid NOT NULL,id text NOT NULL,claim_id text NOT NULL,stage text NOT NULL CHECK(stage IN ('DRAFT','SUBMITTED','ACKNOWLEDGED','APPROVED','REJECTED','PAID')),reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 250),notes text NOT NULL CHECK(length(trim(notes)) BETWEEN 1 AND 4000),actor_id text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,claim_id,stage),FOREIGN KEY(hospital_id,claim_id) REFERENCES cloud_emr.insurance_claims(hospital_id,id),FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['cloud_hmo_claim_snapshot','cloud_hmo_claim_events'] LOOP
 EXECUTE format('ALTER TABLE cloud_emr.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE cloud_emr.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON cloud_emr.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control',t);
 END LOOP; END $$;
CREATE POLICY hmo_snapshot_read ON cloud_emr.cloud_hmo_claim_snapshot FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY hmo_snapshot_insert ON cloud_emr.cloud_hmo_claim_snapshot FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND created_by=cloud_core.hmo_admin());
CREATE POLICY hmo_claim_events_read ON cloud_emr.cloud_hmo_claim_events FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_staff() IS NOT NULL);
CREATE POLICY hmo_claim_events_insert ON cloud_emr.cloud_hmo_claim_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.hmo_admin() AND stage<>'PAID');
CREATE POLICY hmo_source_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND (cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY hmo_source_encounter_read ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='LOCKED' AND cloud_core.hmo_staff() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=encounters.hospital_id AND i."encounterId"=encounters.id AND i."patientId"=encounters."patientId" AND i.notes='CLOUD_HMO_RECONCILED' AND i."paymentType"='INSURANCE'));
CREATE POLICY hmo_source_payment_read ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND (cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL) AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id=payments."invoiceId" AND i.notes='CLOUD_HMO_RECONCILED' AND i."paymentType"='INSURANCE'));
CREATE POLICY hmo_native_claim_read ON cloud_emr.insurance_claims FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND (cloud_core.hmo_staff() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY hmo_native_claim_insert ON cloud_emr.insurance_claims FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_HMO_CLAIM' AND cloud_core.hmo_admin() IS NOT NULL AND status='DRAFT' AND "claimAmount">0 AND "amountReceived" IS NULL AND "invoiceId" IS NOT NULL AND "hmoCompanyId" IS NOT NULL);
CREATE POLICY hmo_native_claim_line_insert ON cloud_emr.insurance_claim_lines FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL AND "invoiceLineId" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.insurance_claims c JOIN cloud_emr.invoice_lines l ON l.hospital_id=c.hospital_id AND l."invoiceId"=c."invoiceId" WHERE c.hospital_id=insurance_claim_lines.hospital_id AND c.id=insurance_claim_lines."claimId" AND l.id=insurance_claim_lines."invoiceLineId" AND c.notes='CLOUD_HMO_CLAIM' AND c.status='DRAFT'));
CREATE POLICY hmo_native_claim_line_read ON cloud_emr.insurance_claim_lines FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.insurance_claims c WHERE c.hospital_id=insurance_claim_lines.hospital_id AND c.id=insurance_claim_lines."claimId" AND c.notes='CLOUD_HMO_CLAIM'));
CREATE POLICY hmo_claim_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.hmo_admin() AND action IN ('HMO_CLAIM_CREATED','HMO_CLAIM_STAGE_ATTESTED','HMO_CLAIM_BATCH_PREPARED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.draft_hmo_claim(p_invoice text,p_enrolment text,p_reference text,p_notes text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); i cloud_emr.invoices%ROWTYPE; l cloud_emr.invoice_lines%ROWTYPE; e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; a cloud_emr.hmo_authorizations%ROWTYPE; enc cloud_emr.encounters%ROWTYPE; company_name text; plan_auth boolean; cid text:=gen_random_uuid()::text; service_day date; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date; total_paid numeric; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO administrator required' USING ERRCODE='42501'; END IF;
 IF length(trim(coalesce(p_reference,''))) NOT BETWEEN 1 AND 250 OR length(trim(coalesce(p_notes,''))) NOT BETWEEN 1 AND 4000 THEN RAISE EXCEPTION 'Explicit reconciliation reference and notes required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO i FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_HMO_RECONCILED' AND "paymentType"='INSURANCE' AND "encounterId" IS NOT NULL AND "visitId" IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Reconciled insurance source invoice not found' USING ERRCODE='P0002'; END IF;
 IF i.status NOT IN ('ISSUED','PARTIAL') OR i.discount<>0 OR i."netAmount"<>i."totalAmount" OR i."balanceDue"<>i."netAmount"-i."paidAmount" OR i."balanceDue"<=0 THEN RAISE EXCEPTION 'Source invoice inconsistent' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND "invoiceId"=i.id) THEN RAISE EXCEPTION 'Invoice already claimed' USING ERRCODE='23505'; END IF;
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment AND patient_id=i."patientId";
 IF NOT FOUND THEN RAISE EXCEPTION 'Matching enrolment not found' USING ERRCODE='P0002'; END IF;
 IF NOT cloud_core.current_hmo_eligibility(e.id) THEN RAISE EXCEPTION 'Current attested eligibility required' USING ERRCODE='23505'; END IF;
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=i."encounterId" AND "patientId"=e.patient_id AND status='LOCKED' AND "lockedAt" IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Locked service encounter required' USING ERRCODE='23505'; END IF;
 service_day:=(enc."lockedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Lagos')::date;
 IF service_day<>today OR enc."lockedAt">now() AT TIME ZONE 'UTC' OR NOT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_eligibility_events v WHERE v.hospital_id=tenant AND v.enrolment_id=e.id AND v.seq=(SELECT max(seq) FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id) AND v.decision='VERIFIED' AND v.recorded_at<=enc."lockedAt" AT TIME ZONE 'UTC' AND v.valid_until>=service_day) THEN RAISE EXCEPTION 'Same-day service with prior attestation required' USING ERRCODE='23505'; END IF;
 SELECT count(*) INTO n FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id;
 IF n<>1 THEN RAISE EXCEPTION 'One reconciled service line required' USING ERRCODE='23505'; END IF;
 SELECT * INTO l FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=i.id AND "serviceId" IS NOT NULL AND "drugItemId" IS NULL AND quantity=1 AND "approvalStatus"='APPROVED';
 IF NOT FOUND THEN RAISE EXCEPTION 'Approved catalog service line required' USING ERRCODE='23505'; END IF;
 SELECT * INTO t FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=e.plan_id AND service_id=l."serviceId" AND service_day BETWEEN effective_from AND effective_until;
 IF NOT FOUND OR t.covered_amount<=0 OR l."totalPrice"<>t.gross_amount OR l."unitPrice"<>t.gross_amount OR i."totalAmount"<>t.gross_amount OR i."paidAmount"<>t.copay_amount OR i."balanceDue"<>t.covered_amount THEN RAISE EXCEPTION 'Invoice and tariff/copay mismatch' USING ERRCODE='23505'; END IF;
 SELECT coalesce(sum(amount),0) INTO total_paid FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id AND method IN ('CASH','POS','BANK_TRANSFER');
 IF total_paid<>t.copay_amount OR EXISTS(SELECT 1 FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=i.id AND (method NOT IN ('CASH','POS','BANK_TRANSFER') OR amount<=0)) THEN RAISE EXCEPTION 'Actual copay ledger mismatch' USING ERRCODE='23505'; END IF;
 SELECT p.authorization_required,c.name INTO plan_auth,company_name FROM cloud_emr.cloud_hmo_plans p JOIN cloud_emr.hmo_companies c ON c.hospital_id=p.hospital_id AND c.id=p.company_id WHERE p.hospital_id=tenant AND p.id=e.plan_id AND p.active AND c."isActive";
 IF NOT FOUND THEN RAISE EXCEPTION 'Active plan and company required' USING ERRCODE='23505'; END IF;
 IF plan_auth OR t.authorization_required OR l."hmoAuthorizationId" IS NOT NULL THEN
  SELECT * INTO a FROM cloud_emr.hmo_authorizations WHERE hospital_id=tenant AND id=l."hmoAuthorizationId" AND cloud_enrolment_id=e.id AND "patientId"=e.patient_id AND "hmoCompanyId"=e.company_id AND cloud_plan_id=e.plan_id AND "serviceId"=l."serviceId" AND status='APPROVED' AND "authorizedAt"<=enc."lockedAt" AND "expiresAt">=enc."lockedAt" AND "revokedAt" IS NULL AND "verificationCode" IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Matching prior authorization required' USING ERRCODE='23505'; END IF;
 END IF;
 INSERT INTO cloud_emr.insurance_claims(hospital_id,id,"invoiceId","insurerName","hmoCompanyId","monthlyClaimPeriod","authCode","claimAmount",status,notes,"updatedAt") VALUES(tenant,cid,i.id,company_name,e.company_id,to_char(service_day,'YYYY-MM'),a."verificationCode",t.covered_amount,'DRAFT','CLOUD_HMO_CLAIM',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.insurance_claim_lines(hospital_id,id,"claimId","invoiceLineId") VALUES(tenant,gen_random_uuid()::text,cid,l.id);
 INSERT INTO cloud_emr.cloud_hmo_claim_snapshot(hospital_id,claim_id,invoice_id,invoice_line_id,patient_id,company_id,plan_id,enrolment_id,tariff_id,service_id,authorization_id,service_date,gross,covered,copay,source_reference,created_by) VALUES(tenant,cid,i.id,l.id,e.patient_id,e.company_id,e.plan_id,e.id,t.id,l."serviceId",a.id,service_day,t.gross_amount,t.covered_amount,t.copay_amount,p_reference,actor);
 INSERT INTO cloud_emr.cloud_hmo_claim_events(hospital_id,id,claim_id,stage,reference,notes,actor_id) VALUES(tenant,gen_random_uuid()::text,cid,'DRAFT',p_reference,p_notes,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_CLAIM_CREATED','InsuranceClaim',cid);
 RETURN jsonb_build_object('id',cid,'invoiceId',i.id,'amount',t.covered_amount::text,'status','DRAFT','sentToInsurer',false,'clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.read_hmo_claim(p_claim text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); c cloud_emr.insurance_claims%ROWTYPE; s cloud_emr.cloud_hmo_claim_snapshot%ROWTYPE; history jsonb;
BEGIN
 IF cloud_core.hmo_staff() IS NULL AND cloud_core.billing_actor('CASH') IS NULL THEN RAISE EXCEPTION 'HMO or financial staff required' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM cloud_emr.insurance_claims WHERE hospital_id=tenant AND id=p_claim AND notes='CLOUD_HMO_CLAIM';
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO s FROM cloud_emr.cloud_hmo_claim_snapshot WHERE hospital_id=tenant AND claim_id=c.id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Claim snapshot missing' USING ERRCODE='23505'; END IF;
 IF cloud_core.hmo_staff() IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id' ORDER BY recorded_at,id),'[]'::jsonb) INTO history FROM cloud_emr.cloud_hmo_claim_events x WHERE hospital_id=tenant AND claim_id=c.id;
 END IF;
 RETURN jsonb_build_object('id',c.id,'invoiceId',c."invoiceId",'status',c.status,'claimAmount',c."claimAmount"::text,'amountReceived',coalesce(c."amountReceived",0)::numeric(12,2)::text,'gross',s.gross::text,'copay',s.copay::text,'history',history,'externallyVerified',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.draft_hmo_claim(text,text,text,text),cloud_emr.read_hmo_claim(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.draft_hmo_claim(text,text,text,text),cloud_emr.read_hmo_claim(text) TO zak_cloud_runtime;
COMMIT;
