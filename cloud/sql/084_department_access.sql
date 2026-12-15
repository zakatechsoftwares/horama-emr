BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.platform_staff_events DROP CONSTRAINT event_actor, ADD CONSTRAINT event_actor CHECK ((invited_by IS NULL AND operator_id IS NOT NULL AND session_id IS NOT NULL) OR (invited_by IS NOT NULL AND operator_id IS NULL AND session_id IS NULL AND action='LINKED' AND native_role IN ('NURSE','DOCTOR','RECEPTIONIST','LAB_TECHNICIAN','LAB_SCIENTIST','CASHIER','PHARMACIST','PHYSIOTHERAPIST')));

DROP POLICY self_native_insert ON cloud_emr.users;
CREATE POLICY self_native_insert ON cloud_emr.users FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND role IN ('NURSE','DOCTOR','RECEPTIONIST','LAB_TECHNICIAN','LAB_SCIENTIST','CASHIER','PHARMACIST','PHYSIOTHERAPIST') AND cloud_core.export_admin_identity() IS NOT NULL);
CREATE OR REPLACE FUNCTION cloud_core.admin_invite(p_first text,p_last text,p_email text,p_role text,p_staff text,p_hash text,p_issuer text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE h uuid:=cloud_core.context_hospital();a uuid:=cloud_core.export_admin_identity();i uuid:=gen_random_uuid();s text:=gen_random_uuid()::text;deadline timestamptz:=clock_timestamp()+interval '24 hours';
BEGIN
 IF a IS NULL OR NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=h AND status='ACTIVE') THEN RAISE EXCEPTION 'Active hospital administrator required' USING ERRCODE='42501';END IF;
 IF coalesce(p_hash,'') !~ '^[a-f0-9]{64}$' OR p_issuer IS NULL THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||h::text,0));
 IF p_staff IS NULL THEN
  IF coalesce(p_role,'') NOT IN ('NURSE','DOCTOR','RECEPTIONIST','LAB_TECHNICIAN','LAB_SCIENTIST','CASHIER','PHARMACIST','PHYSIOTHERAPIST') OR length(trim(coalesce(p_first,''))) NOT BETWEEN 1 AND 80 OR length(trim(coalesce(p_last,''))) NOT BETWEEN 1 AND 80 OR coalesce(p_email,'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' OR p_email<>lower(p_email) OR length(p_email)>254 THEN RAISE EXCEPTION 'Invalid details' USING ERRCODE='22023';END IF;
  INSERT INTO cloud_core.identities(id,email) VALUES(i,p_email);
  INSERT INTO cloud_core.memberships(hospital_id,identity_id,role) VALUES(h,i,CASE p_role WHEN 'DOCTOR' THEN 'CLINICIAN' WHEN 'NURSE' THEN 'NURSE' ELSE 'STAFF' END);
  INSERT INTO cloud_emr.users(hospital_id,id,"staffId",email,"passwordHash","firstName","lastName",role,"updatedAt") VALUES(h,s,'ZC-'||s,p_email,'DISABLED-NOT-A-PASSWORD-HASH',trim(p_first),trim(p_last),p_role::cloud_emr."UserRole",now() AT TIME ZONE 'UTC');
  INSERT INTO cloud_core.staff_links(hospital_id,identity_id,staff_id) VALUES(h,i,s);
  INSERT INTO cloud_core.platform_staff_events(id,request_id,hospital_id,identity_id,staff_id,action,native_role,reference,invited_by) VALUES(gen_random_uuid(),gen_random_uuid(),h,i,s,'LINKED',p_role,'Hospital administrator invitation',a);
 ELSE
  s:=p_staff;
  SELECT identity_id INTO i FROM cloud_core.platform_staff_events WHERE hospital_id=h AND staff_id=s AND invited_by IS NOT NULL;
  IF i IS NULL OR EXISTS(SELECT 1 FROM cloud_core.platform_staff_events WHERE hospital_id=h AND staff_id=s AND action='DEACTIVATED') OR cloud_core.staff_holds() ? s THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='P0002';END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cloud:identity-binding:'||i::text,0));
  UPDATE cloud_core.auth_invitations SET revoked_at=clock_timestamp() WHERE hospital_id=h AND identity_id=i AND invited_by IS NOT NULL AND consumed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation already accepted' USING ERRCODE='23505';END IF;
 END IF;
 INSERT INTO cloud_core.auth_invitations(id,hospital_id,identity_id,issuer,token_hash,invited_by,reference,expires_at) VALUES(gen_random_uuid(),h,i,p_issuer,p_hash,a,'Hospital admin Google enrollment',deadline);
 RETURN jsonb_build_object('staffId',s,'expires',deadline);
END $$;

CREATE FUNCTION cloud_emr.cash_queue() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
BEGIN
 IF cloud_core.billing_actor('CASH') IS NULL THEN RAISE EXCEPTION 'Cashier required' USING ERRCODE='42501'; END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) FROM (SELECT id,"invoiceNo","encounterId","balanceDue"::text AS amount FROM cloud_emr.invoices WHERE hospital_id=cloud_core.context_hospital() AND status='ISSUED' AND notes='CLOUD_CONSULTATION' AND "paymentType"='OUT_OF_POCKET' ORDER BY "issuedAt",id LIMIT 100)q);
END $$;
CREATE FUNCTION cloud_emr.doctor_items() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE doc text:=cloud_core.clinical_actor('DOCTOR');h uuid:=cloud_core.context_hospital();
BEGIN
 IF doc IS NULL THEN RAISE EXCEPTION 'Doctor required' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('services',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT id,name,category,price::text FROM cloud_emr.services WHERE hospital_id=h AND "isActive" AND category IN ('CONSULTATION','LABORATORY','INVESTIGATION') ORDER BY name LIMIT 100)q),
 'encounters',(SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]') FROM (SELECT id,"visitId","patientId",status FROM cloud_emr.encounters WHERE hospital_id=h AND "doctorId"=doc AND status IN ('DRAFT','SUBMITTED') ORDER BY "updatedAt" DESC LIMIT 100)q));
END $$;
REVOKE ALL ON FUNCTION cloud_emr.cash_queue(),cloud_emr.doctor_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.cash_queue(),cloud_emr.doctor_items() TO zak_cloud_runtime;
COMMIT;
