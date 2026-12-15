BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE OR REPLACE FUNCTION cloud_emr.settle_registration_cash(p_invoice text,p_amount numeric,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; inv cloud_emr.invoices%ROWTYPE; payment cloud_emr.payments%ROWTYPE; payment_id text:=gen_random_uuid()::text; receipt text; ref text; n int;
BEGIN
 actor:=cloud_core.billing_actor('CASH');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized cashier' USING ERRCODE='42501'; END IF;
 IF p_invoice IS NULL OR length(p_invoice)>128 OR p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Invalid cash settlement' USING ERRCODE='22023'; END IF;
 ref:='ZC-REG:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice AND notes='CLOUD_REGISTRATION' AND "visitId" IS NOT NULL AND "encounterId" IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Registration invoice not found' USING ERRCODE='P0002'; END IF;
 SELECT * INTO payment FROM cloud_emr.payments WHERE hospital_id=tenant AND reference=ref;
 IF FOUND THEN
  IF payment."invoiceId"<>p_invoice OR payment.amount<>p_amount OR payment."processedById"<>actor THEN RAISE EXCEPTION 'Idempotency key already used' USING ERRCODE='23505'; END IF;
  RETURN jsonb_build_object('paymentId',payment.id,'receiptNo',payment."receiptNo",'invoiceId',p_invoice,'amount',payment.amount::text,'status','PAID','replayed',true);
 END IF;
 IF inv.status<>'ISSUED' OR inv."paidAmount"<>0 OR inv.discount<>0 OR inv."balanceDue"<>inv."netAmount" OR inv."netAmount"<>inv."totalAmount" THEN RAISE EXCEPTION 'Invoice not eligible' USING ERRCODE='23505'; END IF;
 IF p_amount<>inv."balanceDue" THEN RAISE EXCEPTION 'Exact full balance required' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM cloud_emr.visits WHERE hospital_id=tenant AND id=inv."visitId" AND "patientId"=inv."patientId" AND status='WAITING_PAYMENT' AND registration_service_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Visit not awaiting payment' USING ERRCODE='23505'; END IF;
 SELECT count(*) INTO n FROM cloud_emr.invoice_lines l JOIN cloud_emr.visits v ON v.hospital_id=l.hospital_id AND v.id=inv."visitId" WHERE l.hospital_id=tenant AND l."invoiceId"=p_invoice AND l."serviceId"=v.registration_service_id AND l.quantity=1 AND l."unitPrice"=p_amount AND l."totalPrice"=p_amount AND l."approvalStatus"='APPROVED';
 IF n<>1 OR (SELECT count(*) FROM cloud_emr.invoice_lines WHERE hospital_id=tenant AND "invoiceId"=p_invoice)<>1 THEN RAISE EXCEPTION 'Registration lines inconsistent' USING ERRCODE='23505'; END IF;
 receipt:='ZC-RCT-'||payment_id;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference)
 VALUES(tenant,payment_id,p_invoice,actor,p_amount,'CASH',receipt,ref);
 UPDATE cloud_emr.invoices SET status='PAID',"paidAmount"=p_amount,"balanceDue"=0,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC',"isClearedToQueue"=true WHERE hospital_id=tenant AND id=p_invoice;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Invoice clearance failed'; END IF;
 UPDATE cloud_emr.visits SET status='WAITING_TRIAGE',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=inv."visitId" AND status='WAITING_PAYMENT';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Visit clearance failed'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'REGISTRATION_PAYMENT_RECORDED','Payment',payment_id);
 RETURN jsonb_build_object('paymentId',payment_id,'receiptNo',receipt,'invoiceId',p_invoice,'amount',p_amount::numeric(12,2)::text,'status','PAID','replayed',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.settle_registration_cash(text,numeric,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.settle_registration_cash(text,numeric,uuid) TO zak_cloud_runtime;
COMMIT;
