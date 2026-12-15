-- Separate performed-case surgical charge and exact cash settlement; no care gate.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.theater_cases ADD UNIQUE(hospital_id,id,"patientId");
ALTER TABLE cloud_emr.invoices ADD COLUMN cloud_theatre_case_id text;
ALTER TABLE cloud_emr.invoices ADD FOREIGN KEY(hospital_id,cloud_theatre_case_id,"patientId") REFERENCES cloud_emr.theater_cases(hospital_id,id,"patientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.invoices ADD CHECK(cloud_theatre_case_id IS NULL OR (notes='CLOUD_THEATRE' AND "encounterId" IS NULL AND "visitId" IS NULL AND "paymentType"='OUT_OF_POCKET'));
CREATE UNIQUE INDEX cloud_theatre_invoice_once ON cloud_emr.invoices(hospital_id,cloud_theatre_case_id) WHERE cloud_theatre_case_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_theatre_payment_once ON cloud_emr.payments(hospital_id,"invoiceId") WHERE reference LIKE 'ZC-THEATRE:%';
CREATE UNIQUE INDEX cloud_theatre_payment_request ON cloud_emr.payments(hospital_id,reference) WHERE reference LIKE 'ZC-THEATRE:%';
CREATE POLICY surgical_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_THEATRE' AND cloud_theatre_case_id IS NOT NULL AND (cloud_core.billing_actor('CASH') IS NOT NULL OR EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=invoices.hospital_id AND c.id=invoices.cloud_theatre_case_id AND c."surgeonId"=cloud_core.clinical_actor('DOCTOR'))));
CREATE POLICY surgical_invoice_insert ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_THEATRE' AND cloud_theatre_case_id IS NOT NULL AND "paymentType"='OUT_OF_POCKET' AND status='ISSUED' AND "totalAmount">0 AND "paidAmount"=0 AND discount=0 AND "netAmount"="totalAmount" AND "balanceDue"="netAmount" AND EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=invoices.hospital_id AND c.id=invoices.cloud_theatre_case_id AND c.status='COMPLETED' AND c."surgeonId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY surgical_invoice_settle ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_THEATRE' AND cloud_theatre_case_id IS NOT NULL AND status='ISSUED' AND cloud_core.billing_actor('CASH') IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_THEATRE' AND status='PAID' AND "paidAmount"="netAmount" AND "balanceDue"=0 AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY surgical_line_read ON cloud_emr.invoice_lines FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_THEATRE'));
CREATE POLICY surgical_line_insert ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL AND quantity=1 AND "serviceId" IS NOT NULL AND "drugItemId" IS NULL AND "unitPrice">0 AND "totalPrice"="unitPrice" AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_THEATRE' AND i.status='ISSUED'));
CREATE POLICY surgical_payment_read ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-THEATRE:%' AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY surgical_payment_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-THEATRE:%' AND method='CASH' AND "processedById"=cloud_core.billing_actor('CASH') AND amount>0 AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id=payments."invoiceId" AND i.notes='CLOUD_THEATRE' AND i.status='ISSUED' AND i."balanceDue"=payments.amount));
CREATE POLICY surgical_billing_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId" IS NOT NULL AND ((action='THEATRE_INVOICE_ISSUED' AND "userId"=cloud_core.clinical_actor('DOCTOR')) OR (action='THEATRE_PAYMENT_RECORDED' AND "userId"=cloud_core.billing_actor('CASH'))) AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.issue_theatre_invoice(p_case text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); c cloud_emr.theater_cases%ROWTYPE; fee numeric; label text; iid text:=gen_random_uuid()::text;
BEGIN
 IF doc IS NULL OR NOT cloud_core.theatre_role(doc,'SURGEON') THEN RAISE EXCEPTION 'Configured surgeon required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit charge confirmation required' USING ERRCODE='22023'; END IF;
 SELECT * INTO c FROM cloud_emr.theater_cases WHERE hospital_id=tenant AND id=p_case AND "surgeonId"=doc AND cloud_booking_request IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned case not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||c."admissionId",0));
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.theater_cases t JOIN cloud_emr.cloud_theatre_outcomes o ON o.hospital_id=t.hospital_id AND o.case_id=t.id WHERE t.hospital_id=tenant AND t.id=c.id AND t.status='COMPLETED' AND t."operationNoteId" IS NOT NULL AND o.outcome='PERFORMED') THEN RAISE EXCEPTION 'Only completed performed cases eligible for standard surgical charge' USING ERRCODE='23505'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.patients p WHERE p.hospital_id=tenant AND p.id=c."patientId" AND p."paymentType"='OUT_OF_POCKET') THEN RAISE EXCEPTION 'Out-of-pocket accounting only' USING ERRCODE='22023'; END IF;
 SELECT price,name INTO fee,label FROM cloud_emr.services WHERE hospital_id=tenant AND id=c.cloud_planned_service_id AND category='SURGICAL_PROCEDURE' AND "isActive";
 IF NOT FOUND OR fee IS NULL OR fee<=0 OR fee>9999999999.99 THEN RAISE EXCEPTION 'Eligible catalog fee required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",cloud_theatre_case_id,status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-TH-'||iid,c."patientId",c.id,'ISSUED','OUT_OF_POCKET',fee,fee,fee,'CLOUD_THEATRE',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId",description,quantity,"unitPrice","totalPrice","approvalStatus") VALUES(tenant,gen_random_uuid()::text,iid,c.cloud_planned_service_id,label,1,fee,fee,'APPROVED');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'THEATRE_INVOICE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('caseId',c.id,'invoiceId',iid,'amount',fee::numeric(12,2)::text,'status','ISSUED','clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.settle_theatre_cash(p_invoice text,p_amount numeric,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); inv cloud_emr.invoices%ROWTYPE; pay cloud_emr.payments%ROWTYPE; pid text:=gen_random_uuid()::text; ref text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Invalid cash settlement' USING ERRCODE='22023'; END IF;
 ref:='ZC-THEATRE:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_THEATRE' AND cloud_theatre_case_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Surgical invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO pay FROM cloud_emr.payments WHERE hospital_id=tenant AND reference=ref;
 IF FOUND THEN
  IF pay."invoiceId"<>p_invoice OR pay.amount<>p_amount OR pay."processedById"<>actor THEN RAISE EXCEPTION 'Request already used' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('invoiceId',p_invoice,'paymentId',pay.id,'receiptNo',pay."receiptNo",'status','PAID','replayed',true);
 END IF;
 IF inv.status<>'ISSUED' OR inv."paidAmount"<>0 OR inv.discount<>0 OR inv."balanceDue"<>inv."netAmount" OR inv."netAmount"<>inv."totalAmount" THEN RAISE EXCEPTION 'Invoice settlement conflict' USING ERRCODE='23505'; END IF;
 IF p_amount<>inv."balanceDue" OR (SELECT count(*) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice)<>1 OR (SELECT sum("totalPrice") FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice) IS DISTINCT FROM p_amount THEN RAISE EXCEPTION 'Exact reconciled balance required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference) VALUES(tenant,pid,p_invoice,actor,p_amount,'CASH','ZC-TH-RCT-'||pid,ref);
 UPDATE cloud_emr.invoices SET status='PAID',"paidAmount"=p_amount,"balanceDue"=0,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_invoice AND status='ISSUED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Settlement conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'THEATRE_PAYMENT_RECORDED','Payment',pid);
 RETURN jsonb_build_object('invoiceId',p_invoice,'paymentId',pid,'receiptNo','ZC-TH-RCT-'||pid,'status','PAID','replayed',false);
END $$;
CREATE FUNCTION cloud_emr.read_theatre_invoice(p_invoice text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); inv cloud_emr.invoices%ROWTYPE; lines jsonb; settled numeric;
BEGIN
 IF cloud_core.billing_actor('CASH') IS NULL AND cloud_core.clinical_actor('DOCTOR') IS NULL THEN RAISE EXCEPTION 'Authorized staff required' USING ERRCODE='42501'; END IF;
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_THEATRE';
 IF NOT FOUND THEN RAISE EXCEPTION 'Surgical invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(l)-'hospital_id'),'[]'::jsonb) INTO lines FROM cloud_emr.invoice_lines l WHERE hospital_id=tenant AND "invoiceId"=p_invoice;
 IF cloud_core.billing_actor('CASH') IS NOT NULL THEN SELECT coalesce(sum(amount),0) INTO settled FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=p_invoice AND reference LIKE 'ZC-THEATRE:%'; END IF;
 RETURN jsonb_build_object('invoiceId',inv.id,'caseId',inv.cloud_theatre_case_id,'status',inv.status,'total',inv."totalAmount"::text,'paid',inv."paidAmount"::text,'balance',inv."balanceDue"::text,'lines',lines,'cashLedgerMatches',CASE WHEN settled IS NULL THEN NULL ELSE settled=inv."paidAmount" END);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.issue_theatre_invoice(text,boolean),cloud_emr.settle_theatre_cash(text,numeric,uuid),cloud_emr.read_theatre_invoice(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.issue_theatre_invoice(text,boolean),cloud_emr.settle_theatre_cash(text,numeric,uuid),cloud_emr.read_theatre_invoice(text) TO zak_cloud_runtime;
COMMIT;
