-- Separate routine vaginal delivery billing. Clinical care is independent of payment.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.labour_records ADD UNIQUE(hospital_id,id,"patientId");
ALTER TABLE cloud_emr.invoices ADD COLUMN cloud_delivery_record_id text;
ALTER TABLE cloud_emr.invoices ADD FOREIGN KEY(hospital_id,cloud_delivery_record_id,"patientId") REFERENCES cloud_emr.labour_records(hospital_id,id,"patientId") ON DELETE RESTRICT;
ALTER TABLE cloud_emr.invoices ADD CHECK(cloud_delivery_record_id IS NULL OR (notes='CLOUD_DELIVERY' AND "encounterId" IS NULL AND "visitId" IS NULL AND "paymentType"='OUT_OF_POCKET' AND cloud_theatre_case_id IS NULL AND cloud_anc_booking_id IS NULL));
CREATE UNIQUE INDEX cloud_delivery_invoice_once ON cloud_emr.invoices(hospital_id,cloud_delivery_record_id) WHERE cloud_delivery_record_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_delivery_payment_once ON cloud_emr.payments(hospital_id,"invoiceId") WHERE reference LIKE 'ZC-DELIVERY:%';
CREATE UNIQUE INDEX cloud_delivery_payment_request ON cloud_emr.payments(hospital_id,reference) WHERE reference LIKE 'ZC-DELIVERY:%';
-- Configured exact legacy delivery mode only. Do not infer a tariff from text.
CREATE TABLE cloud_core.delivery_fee_config(hospital_id uuid NOT NULL,delivery_mode text NOT NULL,service_id text NOT NULL,PRIMARY KEY(hospital_id,delivery_mode),FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id) ON DELETE RESTRICT,CHECK(length(trim(delivery_mode)) BETWEEN 1 AND 100));
ALTER TABLE cloud_core.delivery_fee_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.delivery_fee_config FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.delivery_fee_config FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY delivery_config_read ON cloud_core.delivery_fee_config FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY delivery_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND category='LABOUR' AND "isActive" AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
-- Narrow read scope to detect theatre cases for the same assigned maternity admission.
CREATE POLICY delivery_theatre_overlap_read ON cloud_emr.theater_cases FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.labour_records r WHERE r.hospital_id=theater_cases.hospital_id AND r."admissionId"=theater_cases."admissionId" AND r."patientId"=theater_cases."patientId" AND r."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR') AND r.status='DELIVERED'));
CREATE POLICY delivery_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_DELIVERY' AND cloud_delivery_record_id IS NOT NULL AND (cloud_core.billing_actor('CASH') IS NOT NULL OR EXISTS(SELECT 1 FROM cloud_emr.labour_records c WHERE c.hospital_id=invoices.hospital_id AND c.id=invoices.cloud_delivery_record_id AND c."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR'))));
CREATE POLICY delivery_invoice_insert ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_DELIVERY' AND cloud_delivery_record_id IS NOT NULL AND "paymentType"='OUT_OF_POCKET' AND status='ISSUED' AND "totalAmount">0 AND "paidAmount"=0 AND discount=0 AND "netAmount"="totalAmount" AND "balanceDue"="netAmount" AND EXISTS(SELECT 1 FROM cloud_emr.labour_records c WHERE c.hospital_id=invoices.hospital_id AND c.id=invoices.cloud_delivery_record_id AND c.status='DELIVERED' AND c."attendingDoctorId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY delivery_invoice_settle ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_DELIVERY' AND cloud_delivery_record_id IS NOT NULL AND status='ISSUED' AND cloud_core.billing_actor('CASH') IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_DELIVERY' AND status='PAID' AND "paidAmount"="netAmount" AND "balanceDue"=0 AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY delivery_line_read ON cloud_emr.invoice_lines FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_DELIVERY'));
CREATE POLICY delivery_line_insert ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL AND quantity=1 AND "serviceId" IS NOT NULL AND "drugItemId" IS NULL AND "unitPrice">0 AND "totalPrice"="unitPrice" AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_DELIVERY' AND i.status='ISSUED'));
CREATE POLICY delivery_payment_read ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-DELIVERY:%' AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY delivery_payment_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-DELIVERY:%' AND method='CASH' AND "processedById"=cloud_core.billing_actor('CASH') AND amount>0 AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id=payments."invoiceId" AND i.notes='CLOUD_DELIVERY' AND i.status='ISSUED' AND i."balanceDue"=payments.amount));
CREATE POLICY delivery_billing_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId" IS NOT NULL AND ((action='DELIVERY_INVOICE_ISSUED' AND "userId"=cloud_core.clinical_actor('DOCTOR')) OR (action='DELIVERY_PAYMENT_RECORDED' AND "userId"=cloud_core.billing_actor('CASH'))) AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.issue_delivery_invoice(p_record text,p_confirmed boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); doc text:=cloud_core.clinical_actor('DOCTOR'); r cloud_emr.labour_records%ROWTYPE; plan text; mode_value text; fee numeric; label text; svc text; iid text:=gen_random_uuid()::text; babies int;
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Assigned delivery doctor required' USING ERRCODE='42501'; END IF;
 IF p_confirmed IS DISTINCT FROM true THEN RAISE EXCEPTION 'Explicit charge confirmation required' USING ERRCODE='22023'; END IF;
 SELECT * INTO r FROM cloud_emr.labour_records WHERE hospital_id=tenant AND id=p_record AND "attendingDoctorId"=doc AND cloud_fetus_count IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned delivery not found' USING ERRCODE='P0002'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':admission:'||r."admissionId",0));
 IF r.status<>'DELIVERED' THEN RAISE EXCEPTION 'Completed delivery required' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoices WHERE hospital_id=tenant AND cloud_delivery_record_id=r.id) THEN RAISE EXCEPTION 'Delivery already invoiced' USING ERRCODE='23505'; END IF;
 SELECT "billingPlan"::text INTO plan FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=r."ancBookingId" AND "patientId"=r."patientId" AND status='DELIVERED';
 IF NOT FOUND THEN RAISE EXCEPTION 'ANC billing plan unavailable' USING ERRCODE='23505'; END IF;
 IF plan<>'PAY_AS_YOU_GO' THEN RETURN jsonb_build_object('recordId',r.id,'status','PACKAGE_REVIEW_REQUIRED','invoiceId',NULL,'clinicalGate',false); END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.patients p WHERE p.hospital_id=tenant AND p.id=r."patientId" AND p."paymentType"='OUT_OF_POCKET') THEN RAISE EXCEPTION 'Out-of-pocket accounting only' USING ERRCODE='22023'; END IF;
 SELECT count(*),min("modeOfDelivery") INTO babies,mode_value FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND "labourRecordId"=r.id AND cloud_baby_number IS NOT NULL;
 IF babies<>r.cloud_fetus_count OR mode_value IS NULL OR EXISTS(SELECT 1 FROM cloud_emr.labour_delivery_outcome WHERE hospital_id=tenant AND "labourRecordId"=r.id AND "modeOfDelivery" IS DISTINCT FROM mode_value) THEN RAISE EXCEPTION 'Mixed or incomplete delivery mode needs review' USING ERRCODE='23505'; END IF;
 IF mode_value NOT IN ('Spontaneous Vaginal Delivery','SVD','Normal Vaginal Delivery','Vaginal Delivery','Assisted Vaginal Delivery','Vacuum Delivery','Forceps Delivery') THEN RAISE EXCEPTION 'Nonroutine delivery requires billing review' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.theater_cases c WHERE c.hospital_id=tenant AND c."admissionId"=r."admissionId" AND c."patientId"=r."patientId" AND c.status<>'CANCELLED') THEN RETURN jsonb_build_object('recordId',r.id,'status','THEATRE_REVIEW_REQUIRED','invoiceId',NULL,'clinicalGate',false); END IF;
 SELECT s.id,s.price,s.name INTO svc,fee,label FROM cloud_core.delivery_fee_config cfg JOIN cloud_emr.services s ON s.hospital_id=cfg.hospital_id AND s.id=cfg.service_id WHERE cfg.hospital_id=tenant AND cfg.delivery_mode=mode_value AND s.category='LABOUR' AND s."isActive";
 IF NOT FOUND OR fee IS NULL OR fee<=0 OR fee>9999999999.99 OR scale(fee)>2 THEN RAISE EXCEPTION 'Eligible configured delivery tariff required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",cloud_delivery_record_id,status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-DLV-'||iid,r."patientId",r.id,'ISSUED','OUT_OF_POCKET',fee,fee,fee,'CLOUD_DELIVERY',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId",description,quantity,"unitPrice","totalPrice","approvalStatus") VALUES(tenant,gen_random_uuid()::text,iid,svc,label,1,fee,fee,'APPROVED');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,doc,'DELIVERY_INVOICE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('recordId',r.id,'invoiceId',iid,'amount',fee::numeric(12,2)::text,'babyCount',babies,'status','ISSUED','clinicalGate',false);
END $$;
CREATE FUNCTION cloud_emr.settle_delivery_cash(p_invoice text,p_amount numeric,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.billing_actor('CASH'); inv cloud_emr.invoices%ROWTYPE; pay cloud_emr.payments%ROWTYPE; pid text:=gen_random_uuid()::text; ref text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized cashier required' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Invalid cash settlement' USING ERRCODE='22023'; END IF;
 ref:='ZC-DELIVERY:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_DELIVERY' AND cloud_delivery_record_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivery invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO pay FROM cloud_emr.payments WHERE hospital_id=tenant AND reference=ref;
 IF FOUND THEN
  IF pay."invoiceId"<>p_invoice OR pay.amount<>p_amount OR pay."processedById"<>actor THEN RAISE EXCEPTION 'Request already used' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('invoiceId',p_invoice,'paymentId',pay.id,'receiptNo',pay."receiptNo",'status','PAID','replayed',true);
 END IF;
 IF inv.status<>'ISSUED' OR inv."paidAmount"<>0 OR inv.discount<>0 OR inv."balanceDue"<>inv."netAmount" OR inv."netAmount"<>inv."totalAmount" THEN RAISE EXCEPTION 'Invoice settlement conflict' USING ERRCODE='23505'; END IF;
 IF p_amount<>inv."balanceDue" OR (SELECT count(*) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice)<>1 OR (SELECT sum("totalPrice") FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice) IS DISTINCT FROM p_amount THEN RAISE EXCEPTION 'Exact reconciled balance required' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference) VALUES(tenant,pid,p_invoice,actor,p_amount,'CASH','ZC-DLV-RCT-'||pid,ref);
 UPDATE cloud_emr.invoices SET status='PAID',"paidAmount"=p_amount,"balanceDue"=0,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_invoice AND status='ISSUED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Settlement conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'DELIVERY_PAYMENT_RECORDED','Payment',pid);
 RETURN jsonb_build_object('invoiceId',p_invoice,'paymentId',pid,'receiptNo','ZC-DLV-RCT-'||pid,'status','PAID','replayed',false);
END $$;
CREATE FUNCTION cloud_emr.read_delivery_invoice(p_invoice text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); inv cloud_emr.invoices%ROWTYPE; lines jsonb; settled numeric;
BEGIN
 IF cloud_core.billing_actor('CASH') IS NULL AND cloud_core.clinical_actor('DOCTOR') IS NULL THEN RAISE EXCEPTION 'Authorized staff required' USING ERRCODE='42501'; END IF;
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_DELIVERY';
 IF NOT FOUND THEN RAISE EXCEPTION 'Delivery invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(l)-'hospital_id'),'[]'::jsonb) INTO lines FROM cloud_emr.invoice_lines l WHERE hospital_id=tenant AND "invoiceId"=p_invoice;
 IF cloud_core.billing_actor('CASH') IS NOT NULL THEN SELECT coalesce(sum(amount),0) INTO settled FROM cloud_emr.payments WHERE hospital_id=tenant AND "invoiceId"=p_invoice AND reference LIKE 'ZC-DELIVERY:%'; END IF;
 RETURN jsonb_build_object('invoiceId',inv.id,'recordId',inv.cloud_delivery_record_id,'status',inv.status,'total',inv."totalAmount"::text,'paid',inv."paidAmount"::text,'balance',inv."balanceDue"::text,'lines',lines,'cashLedgerMatches',CASE WHEN settled IS NULL THEN NULL ELSE settled=inv."paidAmount" END);
END $$;

REVOKE ALL ON FUNCTION cloud_emr.issue_delivery_invoice(text,boolean),cloud_emr.settle_delivery_cash(text,numeric,uuid),cloud_emr.read_delivery_invoice(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.issue_delivery_invoice(text,boolean),cloud_emr.settle_delivery_cash(text,numeric,uuid),cloud_emr.read_delivery_invoice(text) TO zak_cloud_runtime;
COMMIT;
