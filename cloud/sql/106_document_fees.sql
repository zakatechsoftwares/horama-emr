BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.document_invoices(
 hospital_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('REPORT','BIRTH','DEATH')), document_id text NOT NULL,
 invoice_id text NOT NULL, PRIMARY KEY(hospital_id,kind,document_id), UNIQUE(hospital_id,invoice_id),
 FOREIGN KEY(hospital_id,invoice_id) REFERENCES cloud_emr.invoices(hospital_id,id)
);
ALTER TABLE cloud_emr.document_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.document_invoices FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.document_invoices FROM PUBLIC,zak_cloud_runtime;
CREATE FUNCTION cloud_core.document_billing_scope(h uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core AS $$
 SELECT h=cloud_core.context_hospital() AND current_setting('zakatech.view',true)='document_billing'
 AND (cloud_core.hmo_admin() IS NOT NULL OR cloud_core.billing_actor('CASH') IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION cloud_core.document_billing_scope(uuid) FROM PUBLIC;
CREATE POLICY docbill_link ON cloud_emr.document_invoices TO zak_cloud_owner
 USING(cloud_core.document_billing_scope(hospital_id)) WITH CHECK(cloud_core.document_billing_scope(hospital_id));
CREATE POLICY docbill_report_read ON cloud_emr.medical_reports FOR SELECT TO zak_cloud_owner USING(cloud_core.document_billing_scope(hospital_id));
CREATE POLICY docbill_birth_read ON cloud_emr.birth_certificates FOR SELECT TO zak_cloud_owner USING(cloud_core.document_billing_scope(hospital_id));
CREATE POLICY docbill_death_read ON cloud_emr.death_certificates FOR SELECT TO zak_cloud_owner USING(cloud_core.document_billing_scope(hospital_id));
CREATE POLICY docbill_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner
 USING(cloud_core.document_billing_scope(hospital_id) AND code IN ('ZC-DOCUMENT-REPORT','ZC-DOCUMENT-BIRTH','ZC-DOCUMENT-DEATH'));
CREATE POLICY docbill_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner
 USING(cloud_core.document_billing_scope(hospital_id) AND notes='CLOUD_DOCUMENT_FEE');
CREATE POLICY docbill_invoice_insert ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner
 WITH CHECK(cloud_core.document_billing_scope(hospital_id) AND notes='CLOUD_DOCUMENT_FEE' AND cloud_core.hmo_admin() IS NOT NULL AND "paymentType"='OUT_OF_POCKET' AND status='ISSUED');
CREATE POLICY docbill_invoice_update ON cloud_emr.invoices FOR UPDATE TO zak_cloud_owner
 USING(cloud_core.document_billing_scope(hospital_id) AND notes='CLOUD_DOCUMENT_FEE' AND cloud_core.billing_actor('CASH') IS NOT NULL AND status='ISSUED')
 WITH CHECK(cloud_core.document_billing_scope(hospital_id) AND notes='CLOUD_DOCUMENT_FEE' AND status='PAID' AND "balanceDue"=0);
CREATE POLICY docbill_line ON cloud_emr.invoice_lines FOR INSERT TO zak_cloud_owner
 WITH CHECK(cloud_core.document_billing_scope(hospital_id) AND cloud_core.hmo_admin() IS NOT NULL AND EXISTS(SELECT FROM cloud_emr.invoices i WHERE i.hospital_id=invoice_lines.hospital_id AND i.id="invoiceId" AND i.notes='CLOUD_DOCUMENT_FEE'));
CREATE POLICY docbill_payment_read ON cloud_emr.payments FOR SELECT TO zak_cloud_owner
 USING(cloud_core.document_billing_scope(hospital_id) AND reference LIKE 'ZC-DOC-RCT:%');
CREATE POLICY docbill_payment_insert ON cloud_emr.payments FOR INSERT TO zak_cloud_owner
 WITH CHECK(cloud_core.document_billing_scope(hospital_id) AND "processedById"=cloud_core.billing_actor('CASH') AND method='CASH'
 AND reference LIKE 'ZC-DOC-RCT:%' AND EXISTS(SELECT FROM cloud_emr.invoices i WHERE i.hospital_id=payments.hospital_id AND i.id="invoiceId" AND i.notes='CLOUD_DOCUMENT_FEE'));
CREATE FUNCTION cloud_emr.document_fee(task text,kind text,doc text,amount text,req uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital(); cashier text:=cloud_core.billing_actor('CASH'); pat text; state text; sid text; label text; fee numeric; iid text; inv cloud_emr.invoices%ROWTYPE; previous cloud_emr.payments%ROWTYPE; pid text; ref text; n int;
BEGIN
 IF task IS NULL OR task NOT IN ('issue','read','settle') OR kind IS NULL OR kind NOT IN ('REPORT','BIRTH','DEATH') OR coalesce(length(doc),0) NOT BETWEEN 1 AND 128 THEN RAISE EXCEPTION 'Invalid document fee action' USING ERRCODE='22023';END IF;
 IF (task='issue' AND cloud_core.hmo_admin() IS NULL) OR (task='settle' AND cashier IS NULL)
 OR (task='read' AND cashier IS NULL AND cloud_core.hmo_admin() IS NULL) THEN RAISE EXCEPTION 'Billing role required' USING ERRCODE='42501';END IF;
 PERFORM set_config('zakatech.view','document_billing',true);
 PERFORM pg_advisory_xact_lock(hashtextextended(h::text||':docfee:'||kind||':'||doc,0));
 IF kind='REPORT' THEN SELECT "patientId",status::text INTO pat,state FROM cloud_emr.medical_reports WHERE hospital_id=h AND id=doc;
 ELSIF kind='BIRTH' THEN SELECT "motherPatientId",status::text INTO pat,state FROM cloud_emr.birth_certificates WHERE hospital_id=h AND id=doc;
 ELSE SELECT "patientId",status::text INTO pat,state FROM cloud_emr.death_certificates WHERE hospital_id=h AND id=doc;END IF;
 IF state IS NULL THEN RAISE EXCEPTION 'Document not found' USING ERRCODE='P0002';END IF;
 SELECT i.* INTO inv FROM cloud_emr.document_invoices l JOIN cloud_emr.invoices i ON i.hospital_id=h AND i.id=l.invoice_id
  WHERE l.hospital_id=h AND l.kind=document_fee.kind AND l.document_id=doc;
 IF task='issue' AND inv.id IS NULL THEN
  IF state<>'ISSUED' THEN RAISE EXCEPTION 'Issued document required' USING ERRCODE='23505';END IF;
  SELECT id,name,price INTO sid,label,fee FROM cloud_emr.services WHERE hospital_id=h AND code='ZC-DOCUMENT-'||kind AND category='OTHER' AND "isActive" AND price>0;
  IF sid IS NULL THEN RETURN jsonb_build_object('status','NO_FEE_CONFIGURED');END IF;
  iid:=gen_random_uuid()::text;
  INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt")
   VALUES(h,iid,'ZC-DOC-'||iid,pat,'ISSUED','OUT_OF_POCKET',fee,fee,fee,'CLOUD_DOCUMENT_FEE',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
  INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId",description,quantity,"unitPrice","totalPrice","approvalStatus")
   VALUES(h,gen_random_uuid()::text,iid,sid,label,1,fee,fee,'APPROVED');
  INSERT INTO cloud_emr.document_invoices(hospital_id,kind,document_id,invoice_id) VALUES(h,kind,doc,iid);
  RETURN jsonb_build_object('invoiceId',iid,'status','ISSUED','amount',fee::text,'clinicalGate',false);
 END IF;
 IF inv.id IS NULL THEN RETURN jsonb_build_object('status','NOT_BILLED');END IF;
 IF task<>'settle' THEN RETURN jsonb_build_object('invoiceId',inv.id,'invoiceNumber',inv."invoiceNo",'status',inv.status,'balance',inv."balanceDue"::text,'documentStatus',state);END IF;
 IF req IS NULL OR amount IS NULL OR amount !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' OR amount::numeric<=0 THEN RAISE EXCEPTION 'Exact amount and request required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(h::text||':docfee-payment:'||req,0));
 ref:='ZC-DOC-RCT:'||req;
 SELECT * INTO previous FROM cloud_emr.payments WHERE hospital_id=h AND reference=ref;
 IF FOUND THEN
  IF previous."invoiceId"<>inv.id OR previous.amount<>amount::numeric OR previous."processedById"<>cashier THEN RAISE EXCEPTION 'Payment reference conflict' USING ERRCODE='23505';END IF;
  RETURN jsonb_build_object('invoiceId',inv.id,'status','PAID','receiptNo',previous."receiptNo",'replayed',true);
 END IF;
 IF inv.status<>'ISSUED' OR state<>'ISSUED' OR inv."balanceDue"<>amount::numeric THEN RAISE EXCEPTION 'Invoice, document or amount conflict' USING ERRCODE='23505';END IF;
 pid:=gen_random_uuid()::text;
 INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference)
  VALUES(h,pid,inv.id,cashier,amount::numeric,'CASH','ZC-DOC-RCT-'||pid,ref);
 UPDATE cloud_emr.invoices SET status='PAID',"paidAmount"=amount::numeric,"balanceDue"=0,"paidAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=h AND id=inv.id AND status='ISSUED';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Invoice settlement conflict' USING ERRCODE='23505';END IF;
 RETURN jsonb_build_object('invoiceId',inv.id,'status','PAID','receiptNo','ZC-DOC-RCT-'||pid,'replayed',false);
END $$;
DO $patch$
DECLARE definition text; marker text:=$old$ELSIF task='void' THEN
  kind:=d->>'kind';rid:=d->>'id';$old$;
BEGIN
 SELECT pg_get_functiondef('cloud_emr.clinical_documents(text,jsonb,uuid)'::regprocedure) INTO definition;
 IF (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 THEN RAISE EXCEPTION 'Document void definition changed';END IF;
 EXECUTE replace(definition,marker,marker||$add$
  PERFORM pg_advisory_xact_lock(hashtextextended(h::text||':docfee:'||kind||':'||rid,0));$add$);
END $patch$;
REVOKE ALL ON FUNCTION cloud_emr.document_fee(text,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.document_fee(text,text,text,text,uuid) TO zak_cloud_runtime;
COMMIT;
