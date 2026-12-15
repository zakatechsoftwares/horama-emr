-- Candidate ANC documentation and explicit booking fee accounting, no clinical payment gate.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_emr.anc_pelvic_assessments ADD COLUMN cloud_assessed_by text;
ALTER TABLE cloud_emr.anc_pelvic_assessments ADD FOREIGN KEY(hospital_id,cloud_assessed_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
CREATE POLICY anc_pelvic_read ON cloud_emr.anc_pelvic_assessments FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_pelvic_assessments.hospital_id AND b.id=anc_pelvic_assessments."bookingId" AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_pelvic_insert ON cloud_emr.anc_pelvic_assessments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_assessed_by=cloud_core.clinical_actor('DOCTOR') AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=anc_pelvic_assessments.hospital_id AND b.id=anc_pelvic_assessments."bookingId" AND b.status='ACTIVE' AND b."bookingOfficerId"=cloud_assessed_by));
ALTER TABLE cloud_emr.anc_primary_assessments ADD COLUMN cloud_fetal_findings jsonb;
CREATE POLICY anc_fetal_update ON cloud_emr.anc_primary_assessments FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "assessedById"=cloud_core.clinical_actor('DOCTOR') AND cloud_fetal_findings IS NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND "assessedById"=cloud_core.clinical_actor('DOCTOR') AND cloud_fetal_findings IS NOT NULL);
CREATE TABLE cloud_core.anc_fee_config(hospital_id uuid NOT NULL,plan cloud_emr."AncBillingPlan" NOT NULL,service_id text NOT NULL,PRIMARY KEY(hospital_id,plan),FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id) ON DELETE RESTRICT);
ALTER TABLE cloud_core.anc_fee_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.anc_fee_config FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.anc_fee_config FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY anc_fee_read ON cloud_core.anc_fee_config FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
ALTER TABLE cloud_emr.anc_bookings ADD UNIQUE(hospital_id,id,"patientId");
ALTER TABLE cloud_emr.invoices ADD COLUMN cloud_anc_booking_id text;
ALTER TABLE cloud_emr.invoices ADD FOREIGN KEY(hospital_id,cloud_anc_booking_id,"patientId") REFERENCES cloud_emr.anc_bookings(hospital_id,id,"patientId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX cloud_anc_booking_fee ON cloud_emr.invoices(hospital_id,cloud_anc_booking_id) WHERE cloud_anc_booking_id IS NOT NULL;
CREATE POLICY anc_plan_update ON cloud_emr.anc_bookings FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')) WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='ACTIVE' AND "bookingOfficerId"=cloud_core.clinical_actor('DOCTOR'));
CREATE POLICY anc_service_read ON cloud_emr.services FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND "isActive" AND category='ANC' AND cloud_core.clinical_actor('DOCTOR') IS NOT NULL);
CREATE POLICY anc_invoice_read ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_ANC_BOOKING' AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=invoices.hospital_id AND b.id=invoices.cloud_anc_booking_id AND b."patientId"=invoices."patientId" AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_invoice_insert ON cloud_emr.invoices FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_ANC_BOOKING' AND "encounterId" IS NULL AND "visitId" IS NULL AND "paymentType"='OUT_OF_POCKET' AND status='ISSUED' AND "paidAmount"=0 AND "balanceDue"="netAmount" AND "netAmount"="totalAmount" AND "totalAmount">0 AND EXISTS(SELECT 1 FROM cloud_emr.anc_bookings b WHERE b.hospital_id=invoices.hospital_id AND b.id=invoices.cloud_anc_booking_id AND b."patientId"=invoices."patientId" AND b."bookingOfficerId"=cloud_core.clinical_actor('DOCTOR')));
CREATE POLICY anc_audit_more ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.clinical_actor('DOCTOR') AND action IN ('ANC_PELVIC_RECORDED','ANC_FETAL_FINDINGS_RECORDED','ANC_BOOKING_FEE_ISSUED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.record_anc_pelvic(p_booking text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); aid text:=gen_random_uuid()::text; doctor_name text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 PERFORM cloud_emr.anc_validate_text_fields(p_data,ARRAY['promontory','sacrum','sideWalls','ischialSpines','subPubicAngle','coccyx','interTuberousDiameter','softTissues','overallAssessment','instruction','assessedByRank']::text[],ARRAY[]::text[]);
 IF length(trim(coalesce(p_data->>'overallAssessment',''))) NOT BETWEEN 1 AND 12000 THEN RAISE EXCEPTION 'Documented assessment required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||p_booking,0));
 PERFORM 1 FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND status='ACTIVE' AND "bookingOfficerId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned booking not found' USING ERRCODE='P0002'; END IF;
 SELECT concat_ws(' ',"firstName","lastName") INTO doctor_name FROM cloud_emr.users WHERE hospital_id=tenant AND id=actor;
 INSERT INTO cloud_emr.anc_pelvic_assessments(hospital_id,id,"bookingId",cloud_assessed_by,"assessedByName","promontory","sacrum","sideWalls","ischialSpines","subPubicAngle","coccyx","interTuberousDiameter","softTissues","overallAssessment","instruction","assessedByRank") VALUES(tenant,aid,p_booking,actor,doctor_name,p_data->>'promontory',p_data->>'sacrum',p_data->>'sideWalls',p_data->>'ischialSpines',p_data->>'subPubicAngle',p_data->>'coccyx',p_data->>'interTuberousDiameter',p_data->>'softTissues',p_data->>'overallAssessment',p_data->>'instruction',p_data->>'assessedByRank');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ANC_PELVIC_RECORDED','AncPelvicAssessment',aid);
 RETURN jsonb_build_object('id',aid,'bookingId',p_booking);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_anc_pelvic(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_anc_pelvic(text,jsonb) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.record_anc_fetuses(p_booking text,p_findings jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); expected int; fetus jsonb; ordinal int:=0; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_findings) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Fetal findings required' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_findings) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid fetal count' USING ERRCODE='22023'; END IF;
 FOR fetus IN SELECT value FROM jsonb_array_elements(p_findings) LOOP
  PERFORM cloud_emr.anc_validate_text_fields(fetus,ARRAY['lie','presentation','position','fetalHeartSounds','remarks']::text[],ARRAY['fetusNumber']::text[]);
  ordinal:=ordinal+1;
  IF fetus->'fetusNumber' IS DISTINCT FROM to_jsonb(ordinal) THEN RAISE EXCEPTION 'Explicit consecutive fetus identifiers required' USING ERRCODE='22023'; END IF;
 END LOOP;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||p_booking,0));
 SELECT a."noOfFetuses" INTO expected FROM cloud_emr.anc_primary_assessments a JOIN cloud_emr.anc_bookings b ON b.hospital_id=a.hospital_id AND b.id=a."bookingId" WHERE a.hospital_id=tenant AND a."bookingId"=p_booking AND b.status='ACTIVE' AND b."bookingOfficerId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned assessment not found' USING ERRCODE='P0002'; END IF;
 IF expected IS NULL OR expected<>ordinal THEN RAISE EXCEPTION 'Findings must match documented fetus count' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.anc_primary_assessments SET cloud_fetal_findings=p_findings WHERE hospital_id=tenant AND "bookingId"=p_booking AND cloud_fetal_findings IS NULL;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Fetal findings already documented' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ANC_FETAL_FINDINGS_RECORDED','AncBooking',p_booking);
 RETURN jsonb_build_object('bookingId',p_booking,'fetusCount',expected);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.record_anc_fetuses(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.record_anc_fetuses(text,jsonb) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.issue_anc_booking_fee(p_booking text,p_plan text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); patient text; iid text:=gen_random_uuid()::text; svc text; fee numeric; label text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 IF p_plan IS NULL OR p_plan NOT IN ('PAY_AS_YOU_GO','ALL_INCLUSIVE') THEN RAISE EXCEPTION 'Invalid plan' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':anc-booking:'||p_booking,0));
 SELECT b."patientId" INTO patient FROM cloud_emr.anc_bookings b JOIN cloud_emr.patients p ON p.hospital_id=b.hospital_id AND p.id=b."patientId" WHERE b.hospital_id=tenant AND b.id=p_booking AND b.status='ACTIVE' AND b."bookingOfficerId"=actor AND p."paymentType"='OUT_OF_POCKET';
 IF NOT FOUND THEN RAISE EXCEPTION 'Eligible assigned booking not found' USING ERRCODE='P0002'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.invoices WHERE hospital_id=tenant AND cloud_anc_booking_id=p_booking) THEN RAISE EXCEPTION 'Booking fee already issued' USING ERRCODE='23505'; END IF;
 SELECT s.id,s.price,s.name INTO svc,fee,label FROM cloud_core.anc_fee_config c JOIN cloud_emr.services s ON s.hospital_id=c.hospital_id AND s.id=c.service_id WHERE c.hospital_id=tenant AND c.plan=p_plan::cloud_emr."AncBillingPlan" AND s.category='ANC' AND s."isActive";
 IF NOT FOUND OR fee IS NULL OR fee<=0 THEN RAISE EXCEPTION 'Positive configured ANC fee required' USING ERRCODE='22023'; END IF;
 UPDATE cloud_emr.anc_bookings SET "billingPlan"=p_plan::cloud_emr."AncBillingPlan","updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=p_booking;
 INSERT INTO cloud_emr.invoices(hospital_id,id,"invoiceNo","patientId",cloud_anc_booking_id,status,"paymentType","totalAmount","netAmount","balanceDue",notes,"issuedAt","updatedAt") VALUES(tenant,iid,'ZC-ANC-'||iid,patient,p_booking,'ISSUED','OUT_OF_POCKET',fee,fee,fee,'CLOUD_ANC_BOOKING',now() AT TIME ZONE 'UTC',now() AT TIME ZONE 'UTC');
 INSERT INTO cloud_emr.invoice_lines(hospital_id,id,"invoiceId","serviceId",description,quantity,"unitPrice","totalPrice","approvalStatus") VALUES(tenant,gen_random_uuid()::text,iid,svc,label,1,fee,fee,'APPROVED');
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'ANC_BOOKING_FEE_ISSUED','Invoice',iid);
 RETURN jsonb_build_object('invoiceId',iid,'bookingId',p_booking,'billingPlan',p_plan,'amount',fee::numeric(12,2)::text);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.issue_anc_booking_fee(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.issue_anc_booking_fee(text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_anc_extras(p_booking text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.clinical_actor('DOCTOR'); plan text; pelvic jsonb; findings jsonb; invoice jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 SELECT "billingPlan"::text INTO plan FROM cloud_emr.anc_bookings WHERE hospital_id=tenant AND id=p_booking AND "bookingOfficerId"=actor;
 IF NOT FOUND THEN RAISE EXCEPTION 'Assigned booking not found' USING ERRCODE='P0002'; END IF;
 SELECT to_jsonb(p)-'hospital_id' INTO pelvic FROM cloud_emr.anc_pelvic_assessments p WHERE hospital_id=tenant AND "bookingId"=p_booking;
 SELECT cloud_fetal_findings INTO findings FROM cloud_emr.anc_primary_assessments WHERE hospital_id=tenant AND "bookingId"=p_booking;
 SELECT jsonb_build_object('id',id,'status',status,'amount',"totalAmount"::text) INTO invoice FROM cloud_emr.invoices WHERE hospital_id=tenant AND cloud_anc_booking_id=p_booking;
 RETURN jsonb_build_object('pelvic',pelvic,'fetalFindings',findings,'billingPlan',plan,'invoice',invoice);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_anc_extras(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_anc_extras(text) TO zak_cloud_runtime;
COMMIT;
