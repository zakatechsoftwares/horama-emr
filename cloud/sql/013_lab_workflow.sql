-- Disposable actual-schema laboratory pilot. No external messaging or production release.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.lab_actor(kind text) RETURNS text LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities a ON a.id=l.identity_id
 JOIN cloud_core.sessions s ON s.identity_id=a.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.hospitals h ON h.id=l.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND a.active AND m.active AND s.revoked_at IS NULL AND s.expires_at>now() AND u."isActive"
 AND h.status IN ('ACTIVE','SUSPENDED') AND m.role='STAFF'
 AND ((kind='LAB' AND u.role IN ('LAB_TECHNICIAN','LAB_SCIENTIST')) OR (kind='VERIFY' AND u.role='LAB_SCIENTIST'))
$$;
REVOKE ALL ON FUNCTION cloud_core.lab_actor(text) FROM PUBLIC;
CREATE POLICY lab_owner_encounter ON cloud_emr.encounters FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND status='SUBMITTED' AND cloud_core.lab_actor('LAB') IS NOT NULL);
CREATE POLICY lab_owner_invoice ON cloud_emr.invoices FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND notes='CLOUD_CONSULTATION' AND status='PAID' AND "balanceDue"=0 AND "isClearedToQueue" AND cloud_core.lab_actor('LAB') IS NOT NULL);
-- Existing invoice-line read policy uses visible invoices. All operations below check explicit paid linkage.
CREATE FUNCTION cloud_emr.lab_paid(p_id text,p_enc text,p_patient text,p_service text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_emr.invoices i
 JOIN cloud_emr.invoice_lines l ON l.hospital_id=i.hospital_id AND l."invoiceId"=i.id
 JOIN cloud_emr.encounters e ON e.hospital_id=i.hospital_id AND e.id=i."encounterId" AND e."patientId"=i."patientId"
 WHERE i.hospital_id=cloud_core.context_hospital() AND i.notes='CLOUD_CONSULTATION'
 AND i.status='PAID' AND i."balanceDue"=0 AND i."isClearedToQueue" AND i."paidAmount"=i."netAmount"
 AND e.status='SUBMITTED' AND e.id=p_enc AND e."patientId"=p_patient AND l.cloud_investigation_id=p_id AND l."serviceId"=p_service AND l."approvalStatus"='APPROVED')
$$;
REVOKE ALL ON FUNCTION cloud_emr.lab_paid(text,text,text,text) FROM PUBLIC;
ALTER TABLE cloud_emr.investigations ADD COLUMN cloud_verified_by text, ADD COLUMN cloud_verified_at timestamptz;
ALTER TABLE cloud_emr.investigations ADD FOREIGN KEY(hospital_id,cloud_verified_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT;
CREATE POLICY lab_owner_order_read ON cloud_emr.investigations FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND cloud_core.lab_paid(id,"encounterId","patientId","serviceId") AND (cloud_core.lab_actor('LAB') IS NOT NULL OR ("orderedById"=cloud_core.clinical_actor('DOCTOR') AND status='COMPLETED' AND "reviewedByScientist")));
CREATE POLICY lab_owner_collect ON cloud_emr.investigations FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='PENDING' AND "techId" IS NULL AND cloud_core.lab_actor('LAB') IS NOT NULL AND cloud_core.lab_paid(id,"encounterId","patientId","serviceId"))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='IN_PROGRESS' AND "techId"=cloud_core.lab_actor('LAB') AND "specimenCollectedAt" IS NOT NULL);
CREATE POLICY lab_owner_result ON cloud_emr.investigations FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='IN_PROGRESS' AND "techId"=cloud_core.lab_actor('LAB') AND cloud_core.lab_paid(id,"encounterId","patientId","serviceId"))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='PARTIAL' AND "techId"=cloud_core.lab_actor('LAB') AND result IS NOT NULL AND NOT "reviewedByScientist");
CREATE POLICY lab_owner_verify ON cloud_emr.investigations FOR UPDATE TO zak_cloud_owner
 USING(hospital_id=cloud_core.context_hospital() AND status='PARTIAL' AND "techId"<>cloud_core.lab_actor('VERIFY') AND cloud_core.lab_paid(id,"encounterId","patientId","serviceId"))
 WITH CHECK(hospital_id=cloud_core.context_hospital() AND status='COMPLETED' AND "reviewedByScientist" AND cloud_verified_by=cloud_core.lab_actor('VERIFY') AND cloud_verified_by<>"techId" AND cloud_verified_at IS NOT NULL);
CREATE POLICY lab_owner_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND action IN ('LAB_SPECIMEN_COLLECTED','LAB_RESULT_ENTERED','LAB_RESULT_VERIFIED','LAB_RESULT_READ') AND "userId" IS NOT NULL AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.lab_worklist()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE actor text; output jsonb;
BEGIN
 actor:=cloud_core.lab_actor('LAB');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized laboratory staff' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb) INTO output FROM
 (SELECT id,"patientId","encounterId","serviceId",urgency,status,"techId","clinicalDetails" FROM cloud_emr.investigations
 WHERE hospital_id=cloud_core.context_hospital() AND cloud_request_id IS NOT NULL AND status IN ('PENDING','IN_PROGRESS','PARTIAL')
 AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId") ORDER BY "createdAt",id LIMIT 100) q;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.lab_worklist() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.lab_worklist() TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.collect_lab_specimen(p_id text,p_type text,p_source text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; n int;
BEGIN
 actor:=cloud_core.lab_actor('LAB');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized lab staff' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR length(p_id)>128 OR p_type IS NULL OR length(trim(p_type)) NOT BETWEEN 1 AND 120 OR p_source IS NULL OR length(trim(p_source)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Invalid specimen' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':lab:'||p_id,0));
 UPDATE cloud_emr.investigations SET status='IN_PROGRESS',"techId"=actor,"specimenType"=p_type,"specimenSource"=p_source,"specimenCollectedAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC'
 WHERE hospital_id=tenant AND id=p_id AND status='PENDING' AND "techId" IS NULL AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId");
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Eligible pending investigation not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LAB_SPECIMEN_COLLECTED','Investigation',p_id);
 RETURN jsonb_build_object('id',p_id,'status','IN_PROGRESS');
END $$;
REVOKE ALL ON FUNCTION cloud_emr.collect_lab_specimen(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.collect_lab_specimen(text,text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.enter_lab_result(p_id text,p_result text,p_method text,p_critical boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; n int;
BEGIN
 actor:=cloud_core.lab_actor('LAB');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized lab staff' USING ERRCODE='42501'; END IF;
 IF p_id IS NULL OR length(p_id)>128 OR p_result IS NULL OR length(trim(p_result)) NOT BETWEEN 1 AND 12000 OR p_method IS NULL OR length(trim(p_method)) NOT BETWEEN 1 AND 200 OR p_critical IS NULL THEN RAISE EXCEPTION 'Invalid result' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':lab:'||p_id,0));
 UPDATE cloud_emr.investigations SET status='PARTIAL',result=p_result,"analyticalMethod"=p_method,"hasCriticalResult"=p_critical,"labResultNo"='ZC-LAB-'||id,"updatedAt"=now() AT TIME ZONE 'UTC'
 WHERE hospital_id=tenant AND id=p_id AND status='IN_PROGRESS' AND "techId"=actor AND "specimenCollectedAt" IS NOT NULL AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId");
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Assigned investigation not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LAB_RESULT_ENTERED','Investigation',p_id);
 RETURN jsonb_build_object('id',p_id,'status','PARTIAL','verified',false,'critical',p_critical);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.enter_lab_result(text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.enter_lab_result(text,text,text,boolean) TO zak_cloud_runtime;
-- A different scientist reviews the actual unverified result before signing.
CREATE FUNCTION cloud_emr.lab_review_result(p_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE actor text; output jsonb;
BEGIN
 actor:=cloud_core.lab_actor('VERIFY');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized verifier' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('id',id,'result',result,'method',"analyticalMethod",'critical',"hasCriticalResult",'specimenType',"specimenType",'specimenSource',"specimenSource",'recordedBy',"techId") INTO output
 FROM cloud_emr.investigations WHERE hospital_id=cloud_core.context_hospital() AND id=p_id AND status='PARTIAL' AND "techId"<>actor AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Reviewable result not found' USING ERRCODE='P0002'; END IF;
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.lab_review_result(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.lab_review_result(text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.verify_lab_result(p_id text,p_reviewed_result text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; n int;
BEGIN
 actor:=cloud_core.lab_actor('VERIFY');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized verifier' USING ERRCODE='42501'; END IF;
 IF p_reviewed_result IS NULL OR length(p_reviewed_result)>12000 THEN RAISE EXCEPTION 'Reviewed result required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':lab:'||p_id,0));
 UPDATE cloud_emr.investigations SET status='COMPLETED',"reviewedByScientist"=true,cloud_verified_by=actor,cloud_verified_at=now(),"resultedAt"=now() AT TIME ZONE 'UTC',"updatedAt"=now() AT TIME ZONE 'UTC'
 WHERE hospital_id=tenant AND id=p_id AND status='PARTIAL' AND "techId"<>actor AND result=p_reviewed_result AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId");
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Reviewable result not found or changed' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LAB_RESULT_VERIFIED','Investigation',p_id);
 RETURN jsonb_build_object('id',p_id,'status','COMPLETED','verified',true);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.verify_lab_result(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.verify_lab_result(text,text) TO zak_cloud_runtime;
CREATE FUNCTION cloud_emr.read_verified_lab_result(p_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_emr,cloud_core AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text; output jsonb;
BEGIN
 actor:=cloud_core.clinical_actor('DOCTOR');
 IF actor IS NULL THEN RAISE EXCEPTION 'Unauthorized doctor' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('id',id,'result',result,'critical',"hasCriticalResult",'resultNo',"labResultNo",'verifiedAt',cloud_verified_at,'verifiedBy',cloud_verified_by) INTO output
 FROM cloud_emr.investigations WHERE hospital_id=tenant AND id=p_id AND "orderedById"=actor AND status='COMPLETED' AND "reviewedByScientist" AND cloud_verified_at IS NOT NULL AND cloud_emr.lab_paid(id,"encounterId","patientId","serviceId");
 IF NOT FOUND THEN RAISE EXCEPTION 'Verified result not found' USING ERRCODE='P0002'; END IF;
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'LAB_RESULT_READ','Investigation',p_id);
 RETURN output;
END $$;
REVOKE ALL ON FUNCTION cloud_emr.read_verified_lab_result(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.read_verified_lab_result(text) TO zak_cloud_runtime;
COMMIT;
