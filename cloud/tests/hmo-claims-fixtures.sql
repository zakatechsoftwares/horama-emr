\set ON_ERROR_STOP on
-- Synthetic already-reconciled invoices, never a production invoice producer.
INSERT INTO cloud_emr.encounters(hospital_id,id,"patientId","doctorId","createdById",type,status,"lockedAt","updatedAt")
 SELECT e.hospital_id,'hmo-enc-a'||n,e.patient_id,'clinical-92','clinical-92','OUTPATIENT','LOCKED',clock_timestamp() AT TIME ZONE 'UTC',clock_timestamp() AT TIME ZONE 'UTC' FROM cloud_emr.cloud_hmo_enrolments e CROSS JOIN generate_series(1,2) n WHERE e.membership_no='SYN-50';
INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId","encounterId",status,"paymentType","totalAmount","paidAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt")
 SELECT e.hospital_id,'hmo-inv-a'||n,'SYN-HMO-INV-'||n,e.patient_id,'hmo-enc-a'||n,'PARTIAL','INSURANCE',1000,200,1000,800,'CLOUD_HMO_RECONCILED',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC' FROM cloud_emr.cloud_hmo_enrolments e CROSS JOIN generate_series(1,2) n WHERE e.membership_no='SYN-50';
INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId","hmoAuthorizationId",description,quantity,"unitPrice","totalPrice","approvalStatus")
 SELECT a.hospital_id,'hmo-line-a'||n,'hmo-inv-a'||n,'surgery-a',a.id,'Synthetic reconciled service',1,1000,1000,'APPROVED' FROM cloud_emr.hmo_authorizations a CROSS JOIN generate_series(1,2) n WHERE a."verificationCode"='SYN-CLAIM-'||n;
INSERT INTO cloud_emr.payments(hospital_id,id,"invoiceId","processedById",amount,method,"receiptNo",reference)
 SELECT hospital_id,'hmo-copay-a'||n,'hmo-inv-a'||n,'cashier-a',200,'CASH','SYN-HMO-COPAY-'||n,'SYN-COPAY-'||n FROM cloud_emr.cloud_hmo_enrolments e CROSS JOIN generate_series(1,2) n WHERE e.membership_no='SYN-50';
-- CI-only lookup; fixture database is disposable, no app migration installs this function.
SET ROLE zak_cloud_owner;
CREATE FUNCTION cloud_emr.ci_hmo_claim_enrolment() RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$ SELECT id FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=cloud_core.context_hospital() AND membership_no='SYN-50' AND cloud_core.hmo_admin() IS NOT NULL $$;
REVOKE ALL ON FUNCTION cloud_emr.ci_hmo_claim_enrolment() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.ci_hmo_claim_enrolment() TO zak_cloud_runtime;
RESET ROLE;
