-- Disposable candidate only. Fixed operations under NOLOGIN, NOBYPASSRLS owner.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE POLICY billing_owner_0 ON cloud_core.identities FOR SELECT TO zak_cloud_owner USING (id=cloud_core.context_identity() AND active);
CREATE POLICY billing_owner_1 ON cloud_core.sessions FOR SELECT TO zak_cloud_owner USING (id=cloud_core.context_session() AND identity_id=cloud_core.context_identity() AND revoked_at IS NULL AND expires_at>now());
CREATE POLICY billing_owner_2 ON cloud_core.memberships FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND identity_id=cloud_core.context_identity() AND active);
CREATE POLICY billing_owner_3 ON cloud_core.hospitals FOR SELECT TO zak_cloud_owner USING (id=cloud_core.context_hospital() AND status IN ('ACTIVE','SUSPENDED'));
CREATE POLICY billing_owner_4 ON cloud_core.staff_links FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND identity_id=cloud_core.context_identity());
CREATE POLICY billing_owner_5 ON cloud_emr.users FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND "isActive");
CREATE POLICY billing_owner_6 ON cloud_emr.patients FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND "paymentType"='OUT_OF_POCKET');
CREATE POLICY billing_owner_7 ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND "isActive" AND category='REGISTRATION');
CREATE POLICY billing_owner_8 ON cloud_core.registration_counters FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND counter_key LIKE 'VISIT:%');
CREATE POLICY billing_owner_9 ON cloud_core.registration_counters FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND counter_key LIKE 'VISIT:%' AND last_number=1);
CREATE POLICY billing_owner_10 ON cloud_core.registration_counters FOR UPDATE TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND counter_key LIKE 'VISIT:%') WITH CHECK (hospital_id=cloud_core.context_hospital() AND counter_key LIKE 'VISIT:%');
CREATE POLICY billing_owner_11 ON cloud_emr.visits FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital());
CREATE POLICY billing_owner_12 ON cloud_emr.visits FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND status='WAITING_PAYMENT' AND type='OUTPATIENT' AND registration_service_id IS NOT NULL);
CREATE POLICY billing_owner_13 ON cloud_emr.visits FOR UPDATE TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND status='WAITING_PAYMENT' AND registration_service_id IS NOT NULL) WITH CHECK (hospital_id=cloud_core.context_hospital() AND status='WAITING_TRIAGE' AND registration_service_id IS NOT NULL);
CREATE POLICY billing_owner_14 ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_REGISTRATION' AND "paymentType"='OUT_OF_POCKET' AND "visitId" IS NOT NULL);
CREATE POLICY billing_owner_15 ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_REGISTRATION' AND "paymentType"='OUT_OF_POCKET' AND "visitId" IS NOT NULL AND status='ISSUED' AND "totalAmount">0 AND "paidAmount"=0 AND "balanceDue"="totalAmount" AND "netAmount"="totalAmount" AND discount=0);
CREATE POLICY billing_owner_16 ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_REGISTRATION' AND "paymentType"='OUT_OF_POCKET' AND "visitId" IS NOT NULL AND status='ISSUED') WITH CHECK (hospital_id=cloud_core.context_hospital() AND notes='CLOUD_REGISTRATION' AND "paymentType"='OUT_OF_POCKET' AND "visitId" IS NOT NULL AND status='PAID' AND "paidAmount"="netAmount" AND "balanceDue"=0);
CREATE POLICY billing_owner_17 ON cloud_emr.invoice_lines FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId"));
CREATE POLICY billing_owner_18 ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND quantity=1 AND "unitPrice">0 AND "totalPrice"="unitPrice" AND "serviceId" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id=invoice_lines."invoiceId" AND i.status='ISSUED' AND i."totalAmount"=invoice_lines."totalPrice"));
CREATE POLICY billing_owner_19 ON cloud_emr.payments FOR SELECT TO zak_cloud_owner USING (hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-REG:%');
CREATE POLICY billing_owner_20 ON cloud_emr.payments FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND reference LIKE 'ZC-REG:%' AND method='CASH' AND amount>0 AND "processedById" IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id=payments."invoiceId" AND i.status='ISSUED' AND i."balanceDue"=payments.amount));
CREATE POLICY billing_owner_21 ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK (hospital_id=cloud_core.context_hospital() AND action IN ('REGISTRATION_INVOICE_ISSUED','REGISTRATION_PAYMENT_RECORDED') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
ALTER TABLE cloud_emr.invoices ADD FOREIGN KEY(hospital_id,"visitId","patientId") REFERENCES cloud_emr.visits(hospital_id,id,"patientId") ON DELETE SET NULL ("visitId") ON UPDATE RESTRICT;
CREATE UNIQUE INDEX cloud_reg_payment_request ON cloud_emr.payments(hospital_id,reference) WHERE reference LIKE 'ZC-REG:%';
CREATE UNIQUE INDEX cloud_reg_payment_once ON cloud_emr.payments(hospital_id,"invoiceId") WHERE reference LIKE 'ZC-REG:%';
CREATE FUNCTION cloud_core.billing_actor(kind text) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities a ON a.id=l.identity_id
 JOIN cloud_core.sessions s ON s.identity_id=a.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.hospitals h ON h.id=l.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND a.active AND m.active AND s.revoked_at IS NULL AND s.expires_at>now() AND u."isActive"
 AND h.status IN ('ACTIVE','SUSPENDED')
 AND ((kind='ISSUE' AND ((m.role='STAFF' AND u.role='RECEPTIONIST') OR (m.role='HOSPITAL_ADMIN' AND u.role IN ('ADMIN','PROPRIETOR'))))
 OR (kind='CASH' AND m.role='STAFF' AND u.role='CASHIER'))
$$;
REVOKE ALL ON FUNCTION cloud_core.billing_actor(text) FROM PUBLIC;
CREATE FUNCTION cloud_emr.issue_registration_fee(p_patient text,p_service text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; fee numeric(12,2); service_name text; visit_id text:=gen_random_uuid()::text; invoice_id text:=gen_random_uuid()::text; invoice_no text; queue_no int; day_key text;
BEGIN
 actor:=cloud_core.billing_actor('ISSUE');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized registration actor' USING ERRCODE='42501'; END IF;
 IF p_patient IS NULL OR p_service IS NULL OR length(p_patient)>128 OR length(p_service)>128 THEN RAISE EXCEPTION 'Invalid identifier' USING ERRCODE='22023'; END IF;
 PERFORM 1 FROM cloud_emr.patients WHERE hospital_id=tenant AND id=p_patient;
 IF NOT FOUND THEN RAISE EXCEPTION 'Out-of-pocket patient not found' USING ERRCODE='P0002'; END IF;
 SELECT price,name INTO fee,service_name FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service;
 IF NOT FOUND OR fee<=0 THEN RAISE EXCEPTION 'Positive active registration fee required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':registration:'||p_patient,0));
 IF EXISTS(SELECT 1 FROM cloud_emr.visits WHERE hospital_id=tenant AND "patientId"=p_patient AND registration_service_id IS NOT NULL) THEN RAISE EXCEPTION 'Registration visit already exists' USING ERRCODE='23505'; END IF;
 day_key:='VISIT:'||to_char(now() AT TIME ZONE 'Africa/Lagos','YYYY-MM-DD');
 INSERT INTO cloud_core.registration_counters(hospital_id,counter_key,last_number) VALUES(tenant,day_key,1)
 ON CONFLICT(hospital_id,counter_key) DO UPDATE SET last_number=cloud_core.registration_counters.last_number+1 RETURNING last_number INTO queue_no;
 INSERT INTO cloud_emr.visits(hospital_id,id,"patientId","checkedInById","queueNumber","visitDate","updatedAt",registration_service_id,status)
 VALUES(tenant,visit_id,p_patient,actor,queue_no,now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC',p_service,'WAITING_PAYMENT');
 invoice_no:='ZC-INV-'||invoice_id;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","visitId",status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt")
 VALUES(tenant,invoice_id,invoice_no,p_patient,visit_id,'ISSUED','OUT_OF_POCKET',fee,fee,fee,'CLOUD_REGISTRATION',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId",description,quantity,"unitPrice","totalPrice","approvalStatus")
 VALUES(tenant,gen_random_uuid()::text,invoice_id,p_service,'Registration Fee - '||service_name,1,fee,fee,'APPROVED');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'REGISTRATION_INVOICE_ISSUED','Invoice',invoice_id);
 RETURN jsonb_build_object('invoiceId',invoice_id,'invoiceNo',invoice_no,'visitId',visit_id,'queueNumber',queue_no,'amount',fee::text,'status','WAITING_PAYMENT');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.issue_registration_fee(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.issue_registration_fee(text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.settle_registration_cash(p_invoice text,p_amount numeric,p_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; inv cloud_emr.invoices%ROWTYPE; payment cloud_emr.payments%ROWTYPE; payment_id text:=gen_random_uuid()::text; receipt text; ref text; n int;
BEGIN
 actor:=cloud_core.billing_actor('CASH');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized cashier' USING ERRCODE='42501'; END IF;
 IF p_invoice IS NULL OR length(p_invoice)>128 OR p_request IS NULL OR p_amount IS NULL OR p_amount<=0 OR p_amount>9999999999.99 OR scale(p_amount)>2 THEN RAISE EXCEPTION 'Invalid cash settlement' USING ERRCODE='22023'; END IF;
 ref:='ZC-REG:'||p_request::text;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':invoice:'||p_invoice,0));
 SELECT * INTO inv FROM cloud_emr.invoices WHERE hospital_id=tenant AND id=p_invoice;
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
