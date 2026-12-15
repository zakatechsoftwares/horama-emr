-- Isolated routine out-of-pocket consultation billing. No lab/pharmacy execution.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY consultation_owner_0 ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND "isActive" AND category='CONSULTATION' AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY consultation_owner_1 ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND status='SUBMITTED' AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY consultation_owner_2 ON cloud_emr.encounters FOR UPDATE TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='DRAFT') WITH CHECK (hospital_id=cloud_core.context_hospital() AND "doctorId"=cloud_core.clinical_actor('DOCTOR') AND status='SUBMITTED' AND "submittedAt" IS NOT NULL);
CREATE POLICY consultation_owner_3 ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND status='WITH_DOCTOR' AND "doctorId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK (hospital_id=cloud_core.context_hospital() AND status='WAITING_PAYMENT' AND "doctorId"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY consultation_owner_4 ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND status='WAITING_PAYMENT' AND cloud_core.billing_actor('CASH') IS NOT NULL) WITH CHECK (hospital_id=cloud_core.context_hospital() AND status IN ('WAITING_RESULTS','WAITING_PHARMACY') AND cloud_core.billing_actor('CASH') IS NOT NULL);
CREATE POLICY consultation_owner_5 ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_CONSULTATION' AND "paymentType"='OUT_OF_POCKET' AND "encounterId" IS NOT NULL AND "visitId" IS NULL AND (cloud_core.clinical_actor('DOCTOR') IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL));
CREATE POLICY consultation_owner_6 ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_CONSULTATION' AND "paymentType"='OUT_OF_POCKET' AND "encounterId" IS NOT NULL AND "visitId" IS NULL AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL AND status='ISSUED' AND "totalAmount">0 AND "paidAmount"=0 AND "balanceDue"="totalAmount" AND "netAmount"="totalAmount" AND discount=0);
CREATE POLICY consultation_owner_7 ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_CONSULTATION' AND "paymentType"='OUT_OF_POCKET' AND "encounterId" IS NOT NULL AND "visitId" IS NULL AND cloud_core.billing_actor('CASH') IS NOT NULL AND status='ISSUED') WITH CHECK (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_CONSULTATION' AND "paymentType"='OUT_OF_POCKET' AND "encounterId" IS NOT NULL AND "visitId" IS NULL AND cloud_core.billing_actor('CASH') IS NOT NULL AND status='PAID' AND "paidAmount"="netAmount" AND "balanceDue"=0);
CREATE POLICY consultation_owner_8 ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL AND quantity>0 AND "unitPrice">=0 AND "totalPrice"="unitPrice"*quantity AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.notes='CLOUD_CONSULTATION' AND i.status='ISSUED'));
CREATE POLICY consultation_owner_9 ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND reference LIKE 'ZC-CONSULT:%');
CREATE POLICY consultation_owner_10 ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND cloud_core.billing_actor('CASH') IS NOT NULL AND reference LIKE 'ZC-CONSULT:%' AND method='CASH' AND amount>0 AND "processedById"=cloud_core.billing_actor('CASH') AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id=payments."invoiceId" AND i.notes='CLOUD_CONSULTATION' AND i.status='ISSUED' AND i."balanceDue"=payments.amount));
CREATE POLICY consultation_owner_11 ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND action IN ('CONSULTATION_SUBMITTED','CONSULTATION_PAYMENT_RECORDED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
ALTER TABLE cloud_emr.invoices ADD FOREIGN KEY(hospital_id,"encounterId","patientId") REFERENCES cloud_emr.encounters(hospital_id,id,"patientId") ON DELETE SET NULL ("encounterId") ON UPDATE RESTRICT;
ALTER TABLE cloud_emr.invoice_lines ADD COLUMN cloud_investigation_id text, ADD COLUMN cloud_prescription_line_id text;
ALTER TABLE cloud_emr.invoice_lines ADD FOREIGN KEY(hospital_id,cloud_investigation_id) REFERENCES cloud_emr.investigations(hospital_id,id) ON DELETE RESTRICT, ADD FOREIGN KEY(hospital_id,cloud_prescription_line_id) REFERENCES cloud_emr.prescription_lines(hospital_id,id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_billed_investigation ON cloud_emr.invoice_lines(hospital_id,cloud_investigation_id) WHERE cloud_investigation_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_billed_prescription_line ON cloud_emr.invoice_lines(hospital_id,cloud_prescription_line_id) WHERE cloud_prescription_line_id IS NOT NULL;
CREATE UNIQUE INDEX cloud_consult_payment_request ON cloud_emr.payments(hospital_id,reference) WHERE reference LIKE 'ZC-CONSULT:%';
CREATE UNIQUE INDEX cloud_consult_payment_once ON cloud_emr.payments(hospital_id,"invoiceId") WHERE reference LIKE 'ZC-CONSULT:%';
CREATE FUNCTION cloud_emr.submit_consultation(p_encounter text,p_consult_service text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; patient text; enc cloud_emr.encounters%ROWTYPE; item record; fee numeric; label text; lines jsonb; total numeric; invoice_id text:=gen_random_uuid()::text; invoice_no text; n int; lab_count int; rx_count int;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 patient:=cloud_emr.order_patient(p_encounter,actor);
 SELECT * INTO enc FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=p_encounter;
 IF coalesce(length(trim(enc."historyOfPresentingComplaint")),0)=0 OR coalesce(length(trim(enc."managementPlan")),0)=0 THEN RAISE EXCEPTION 'Complete draft history and plan required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM cloud_emr.patients WHERE hospital_id=tenant AND id=patient AND "paymentType"='OUT_OF_POCKET';
 IF NOT FOUND THEN RAISE EXCEPTION 'Out-of-pocket billing only' USING ERRCODE='22023'; END IF;
 SELECT price,name INTO fee,label FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_consult_service AND "isActive" AND category='CONSULTATION';
 IF NOT FOUND OR fee<0 THEN RAISE EXCEPTION 'Valid consultation service required' USING ERRCODE='22023'; END IF;
 lines:=jsonb_build_array(jsonb_build_object('service',p_consult_service,'description',label,'quantity',1,'price',fee));
 -- Reject urgent orders rather than placing them behind routine payment clearance.
 SELECT count(*) INTO lab_count FROM cloud_emr.investigations WHERE hospital_id=tenant AND "encounterId"=p_encounter;
 IF EXISTS(SELECT 1 FROM cloud_emr.investigations WHERE hospital_id=tenant AND "encounterId"=p_encounter AND (urgency<>'ROUTINE' OR status<>'PENDING' OR "committedEarly")) THEN RAISE EXCEPTION 'Nonroutine order requires separate workflow' USING ERRCODE='22023'; END IF;
 FOR item IN SELECT i.id,i."serviceId",s.name,s.price FROM cloud_emr.investigations i LEFT JOIN cloud_emr.services s ON s.hospital_id=i.hospital_id AND s.id=i."serviceId" AND s."isActive" AND s.category IN ('LABORATORY','INVESTIGATION') WHERE i.hospital_id=tenant AND i."encounterId"=p_encounter LOOP
  IF item.price IS NULL OR item.price<0 THEN RAISE EXCEPTION 'Invalid lab price' USING ERRCODE='22023'; END IF;
  lines:=lines||jsonb_build_array(jsonb_build_object('service',item."serviceId",'description',item.name,'quantity',1,'price',item.price,'investigation',item.id));
 END LOOP;
 rx_count:=0;
 FOR item IN SELECT l.id,l."drugItemId",l."drugName",l.quantity,d."sellingPrice",l.status,l."dispensedQty" FROM cloud_emr.prescriptions p JOIN cloud_emr.prescription_lines l ON l.hospital_id=p.hospital_id AND l."prescriptionId"=p.id LEFT JOIN cloud_emr.drug_items d ON d.hospital_id=l.hospital_id AND d.id=l."drugItemId" AND d."isActive" AND NOT d."requiresLoadingDose" WHERE p.hospital_id=tenant AND p."encounterId"=p_encounter AND p.status='PENDING' LOOP
  IF item."sellingPrice" IS NULL OR item."sellingPrice"<0 OR item.quantity<=0 OR item.status<>'PENDING' OR item."dispensedQty"<>0 THEN RAISE EXCEPTION 'Invalid prescription price or status' USING ERRCODE='22023'; END IF;
  rx_count:=rx_count+1;
  lines:=lines||jsonb_build_array(jsonb_build_object('drug',item."drugItemId",'description',item."drugName",'quantity',item.quantity,'price',item."sellingPrice",'rxLine',item.id));
 END LOOP;
 IF lab_count+rx_count=0 THEN RAISE EXCEPTION 'At least one routine order required in this candidate' USING ERRCODE='22023'; END IF;
 SELECT sum((x->>'price')::numeric*(x->>'quantity')::int) INTO total FROM jsonb_array_elements(lines) x;
 IF total<=0 OR total>9999999999.99 THEN RAISE EXCEPTION 'Invalid invoice total' USING ERRCODE='22023'; END IF;
 invoice_no:='ZC-CONS-'||invoice_id;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","encounterId",status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt")
 VALUES(tenant,invoice_id,invoice_no,patient,p_encounter,'ISSUED','OUT_OF_POCKET',total,total,total,'CLOUD_CONSULTATION',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId","drugItemId",description,quantity,"unitPrice","totalPrice","approvalStatus",cloud_investigation_id,cloud_prescription_line_id)
 SELECT tenant,gen_random_uuid()::text,invoice_id,x->>'service',x->>'drug',x->>'description',(x->>'quantity')::int,(x->>'price')::numeric,(x->>'price')::numeric*(x->>'quantity')::int,'APPROVED',x->>'investigation',x->>'rxLine' FROM jsonb_array_elements(lines) x;
 UPDATE cloud_emr.encounters SET status='SUBMITTED',"submittedAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_encounter AND "doctorId"=actor AND status='DRAFT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Submission conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.visits SET status='WAITING_PAYMENT',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=enc."visitId" AND "doctorId"=actor AND status='WITH_DOCTOR';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit transition conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'CONSULTATION_SUBMITTED','Encounter',p_encounter);
 RETURN jsonb_build_object('invoiceId',invoice_id,'invoiceNo',invoice_no,'encounterId',p_encounter,'amount',total::numeric(12,2)::text,'lineCount',jsonb_array_length(lines),'status','WAITING_PAYMENT');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.submit_consultation(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.submit_consultation(text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.settle_consultation_cash(p_invoice text,p_amount numeric,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; inv cloud_emr.invoices%ROWTYPE; pay cloud_emr.payments%ROWTYPE; payment_id text:=gen_random_uuid()::text; receipt text; ref text; visit_id text; next_status cloud_emr."VisitStatus"; n int;
BEGIN
 actor:=cloud_core.billing_actor('CASH');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized cashier' USING ERRCODE='42501'; END IF;
 IF p_invoice IS NULL OR length(p_invoice)>128 OR p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Invalid cash settlement' USING ERRCODE='22023'; END IF;
 ref:='ZC-CONSULT:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_CONSULTATION';
 IF NOT FOUND THEN RAISE EXCEPTION 'Consultation invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO pay FROM cloud_emr.payments WHERE hospital_id=tenant AND reference=ref;
 IF FOUND THEN
  IF pay."invoiceId"<>p_invoice OR pay.amount<>p_amount OR pay."processedById"<>actor THEN RAISE EXCEPTION 'Request already used' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('paymentId',pay.id,'receiptNo',pay."receiptNo",'invoiceId',p_invoice,'amount',pay.amount::text,'status','PAID','replayed',true);
 END IF;
 IF inv.status<>'ISSUED' OR inv."paidAmount"<>0 OR inv.discount<>0 OR inv."balanceDue"<>inv."netAmount" OR inv."netAmount"<>inv."totalAmount" THEN RAISE EXCEPTION 'Invoice not eligible' USING ERRCODE='23505'; END IF;
 IF p_amount<>inv."balanceDue" OR (SELECT coalesce(sum("totalPrice"),0) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice)<>p_amount THEN RAISE EXCEPTION 'Exact balance required' USING ERRCODE='22023'; END IF;
 SELECT "visitId" INTO visit_id FROM cloud_emr.encounters WHERE hospital_id=tenant AND id=inv."encounterId" AND "patientId"=inv."patientId" AND status='SUBMITTED';
 IF NOT FOUND OR visit_id IS NULL THEN RAISE EXCEPTION 'Submitted consultation required' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice AND cloud_investigation_id IS NOT NULL) THEN next_status:='WAITING_RESULTS';
 ELSIF EXISTS(SELECT 1 FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice AND cloud_prescription_line_id IS NOT NULL) THEN next_status:='WAITING_PHARMACY';
 ELSE RAISE EXCEPTION 'Missing order lines' USING ERRCODE='23505'; END IF;
 receipt:='ZC-RCT-'||payment_id;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference) VALUES(tenant,payment_id,p_invoice,actor,p_amount,'CASH',receipt,ref);
 UPDATE cloud_emr.invoices SET status='PAID',"paidAmount"=p_amount,"balanceDue"=0,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC',"isClearedToQueue"=true WHERE hospital_id=tenant AND id=p_invoice AND status='ISSUED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Invoice clearance conflict' USING ERRCODE='23505'; END IF;
 UPDATE cloud_emr.visits SET status=next_status,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=visit_id AND "patientId"=inv."patientId" AND status='WAITING_PAYMENT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit clearance conflict' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'CONSULTATION_PAYMENT_RECORDED','Payment',payment_id);
 RETURN jsonb_build_object('paymentId',payment_id,'receiptNo',receipt,'invoiceId',p_invoice,'amount',p_amount::numeric(12,2)::text,'status','PAID','visitStatus',next_status,'replayed',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.settle_consultation_cash(text,numeric,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.settle_consultation_cash(text,numeric,uuid) TO zak_cloud_runtime;
COMMIT;
