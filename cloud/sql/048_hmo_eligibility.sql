-- HMO enrolment and manually attested eligibility; does not change active patient payment type.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.hmo_staff() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT cloud_core.billing_actor('ISSUE')
$$;
REVOKE ALL ON FUNCTION cloud_core.hmo_staff() FROM PUBLIC;
CREATE POLICY hmo_company_staff_read ON cloud_emr.hmo_companies FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_code IS NOT NULL AND cloud_core.hmo_staff() IS NOT NULL);
CREATE POLICY hmo_plan_staff_read ON cloud_emr.cloud_hmo_plans FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_staff() IS NOT NULL);
ALTER TABLE cloud_emr.cloud_hmo_plans ADD UNIQUE(hospital_id,id,company_id);
CREATE TABLE cloud_emr.cloud_hmo_enrolments(
 hospital_id uuid NOT NULL,id text NOT NULL,patient_id text NOT NULL,company_id text NOT NULL,plan_id text NOT NULL,
 membership_no text NOT NULL CHECK(length(trim(membership_no)) BETWEEN 1 AND 100),member_suffix text NOT NULL CHECK(length(member_suffix)<=40),
 relationship text NOT NULL CHECK(relationship IN ('PRINCIPAL','DEPENDANT')),principal_id text,
 valid_from date NOT NULL,valid_until date NOT NULL CHECK(valid_until>=valid_from),created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,id,patient_id,company_id,plan_id),UNIQUE(hospital_id,id,company_id,plan_id,membership_no),
 UNIQUE(hospital_id,company_id,plan_id,membership_no,member_suffix),UNIQUE(hospital_id,patient_id,company_id,plan_id),
 FOREIGN KEY(hospital_id,patient_id) REFERENCES cloud_emr.patients(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,plan_id,company_id) REFERENCES cloud_emr.cloud_hmo_plans(hospital_id,id,company_id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,principal_id,company_id,plan_id,membership_no) REFERENCES cloud_emr.cloud_hmo_enrolments(hospital_id,id,company_id,plan_id,membership_no) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,created_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 CHECK((relationship='PRINCIPAL' AND principal_id IS NULL AND member_suffix='') OR (relationship='DEPENDANT' AND principal_id IS NOT NULL AND principal_id<>id AND length(trim(member_suffix))>0))
);
CREATE TABLE cloud_emr.cloud_hmo_eligibility_events(
 hospital_id uuid NOT NULL,id text NOT NULL,enrolment_id text NOT NULL,seq int NOT NULL CHECK(seq>0),
 decision text NOT NULL CHECK(decision IN ('VERIFIED','INELIGIBLE','REVOKED')),source text NOT NULL CHECK(source IN ('MANUAL','PORTAL')),
 evidence_reference text NOT NULL CHECK(length(trim(evidence_reference)) BETWEEN 1 AND 250),notes text NOT NULL CHECK(length(trim(notes)) BETWEEN 1 AND 4000),
 valid_until date,actor_id text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,enrolment_id,seq),UNIQUE(hospital_id,enrolment_id,evidence_reference),
 FOREIGN KEY(hospital_id,enrolment_id) REFERENCES cloud_emr.cloud_hmo_enrolments(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 CHECK((decision='VERIFIED' AND valid_until IS NOT NULL) OR (decision<>'VERIFIED' AND valid_until IS NULL))
);
DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['cloud_hmo_enrolments','cloud_hmo_eligibility_events'] LOOP
 EXECUTE format('ALTER TABLE cloud_emr.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE cloud_emr.%I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('REVOKE ALL ON cloud_emr.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control',t);
 EXECUTE format('CREATE POLICY hmo_staff_read ON cloud_emr.%I FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_staff() IS NOT NULL)',t);
 END LOOP; END $$;
CREATE POLICY hmo_enrolment_insert ON cloud_emr.cloud_hmo_enrolments FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND created_by=cloud_core.hmo_staff());
CREATE POLICY hmo_eligibility_insert ON cloud_emr.cloud_hmo_eligibility_events FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.hmo_staff());
CREATE POLICY hmo_eligibility_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.hmo_staff() AND action IN ('HMO_ENROLMENT_RECORDED','HMO_ELIGIBILITY_ATTESTED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.enrol_hmo_patient(p_patient text,p_plan text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_staff(); plan cloud_emr.cloud_hmo_plans%ROWTYPE; principal cloud_emr.cloud_hmo_enrolments%ROWTYPE; eid text:=gen_random_uuid()::text; start_date date; end_date date;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO staff required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(p_data,ARRAY['membershipNo','memberSuffix','relationship','principalId','validFrom','validUntil']) OR NOT cloud_core.rehearsal_text(p_data,'membershipNo',100) OR jsonb_typeof(p_data->'memberSuffix') IS DISTINCT FROM 'string' OR length(p_data->>'memberSuffix')>40 OR coalesce(p_data->>'relationship','') NOT IN ('PRINCIPAL','DEPENDANT') OR coalesce(p_data->>'validFrom','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(p_data->>'validUntil','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Invalid enrolment documentation' USING ERRCODE='22023'; END IF;
 start_date:=(p_data->>'validFrom')::date;end_date:=(p_data->>'validUntil')::date;
 IF start_date>end_date THEN RAISE EXCEPTION 'Invalid enrolment period' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT p.* INTO plan FROM cloud_emr.cloud_hmo_plans p JOIN cloud_emr.hmo_companies c ON c.hospital_id=p.hospital_id AND c.id=p.company_id WHERE p.hospital_id=tenant AND p.id=p_plan AND p.active AND c."isActive";
 IF NOT FOUND THEN RAISE EXCEPTION 'Active HMO plan not found' USING ERRCODE='P0002'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id=tenant AND id=p_patient AND "paymentType"='OUT_OF_POCKET') THEN RAISE EXCEPTION 'Eligible registered patient not found' USING ERRCODE='P0002'; END IF;
 IF p_data->>'relationship'='DEPENDANT' THEN
  SELECT * INTO principal FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_data->>'principalId' AND company_id=plan.company_id AND plan_id=plan.id AND membership_no=trim(p_data->>'membershipNo') AND relationship='PRINCIPAL' AND patient_id<>p_patient;
  IF NOT FOUND OR length(trim(p_data->>'memberSuffix'))=0 OR start_date<principal.valid_from OR end_date>principal.valid_until THEN RAISE EXCEPTION 'Matching principal and dependent period required' USING ERRCODE='22023'; END IF;
 ELSIF p_data->'principalId' IS DISTINCT FROM 'null'::jsonb OR p_data->>'memberSuffix'<>'' THEN RAISE EXCEPTION 'Principal cannot have dependent fields' USING ERRCODE='22023'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_enrolments(hospital_id,id,patient_id,company_id,plan_id,membership_no,member_suffix,relationship,principal_id,valid_from,valid_until,created_by) VALUES(tenant,eid,p_patient,plan.company_id,plan.id,trim(p_data->>'membershipNo'),trim(p_data->>'memberSuffix'),p_data->>'relationship',p_data->>'principalId',start_date,end_date,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_ENROLMENT_RECORDED','CloudHmoEnrolment',eid);
 RETURN jsonb_build_object('id',eid,'patientId',p_patient,'planId',plan.id,'status','UNVERIFIED','billingTypeChanged',false);
END $$;
CREATE FUNCTION cloud_emr.attest_hmo_eligibility(p_enrolment text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_staff(); e cloud_emr.cloud_hmo_enrolments%ROWTYPE; mode_value text; end_date date; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date; next_seq int; event_id text:=gen_random_uuid()::text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'HMO staff required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(p_data,ARRAY['decision','source','reference','notes','validUntil']) OR coalesce(p_data->>'decision','') NOT IN ('VERIFIED','INELIGIBLE','REVOKED') OR coalesce(p_data->>'source','') NOT IN ('MANUAL','PORTAL') OR NOT cloud_core.rehearsal_text(p_data,'reference',250) OR NOT cloud_core.rehearsal_text(p_data,'notes',4000) THEN RAISE EXCEPTION 'Explicit source and decision required' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment;
 IF NOT FOUND THEN RAISE EXCEPTION 'Enrolment not found' USING ERRCODE='P0002'; END IF;
 SELECT p.verification_mode INTO mode_value FROM cloud_emr.cloud_hmo_plans p JOIN cloud_emr.hmo_companies c ON c.hospital_id=p.hospital_id AND c.id=p.company_id WHERE p.hospital_id=tenant AND p.id=e.plan_id AND p.active AND c."isActive";
 IF p_data->>'decision'='VERIFIED' THEN
  IF mode_value IS DISTINCT FROM p_data->>'source' OR coalesce(p_data->>'validUntil','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Current configured manual or portal source required' USING ERRCODE='22023'; END IF;
  end_date:=(p_data->>'validUntil')::date;
  IF today NOT BETWEEN e.valid_from AND e.valid_until OR end_date NOT BETWEEN today AND e.valid_until THEN RAISE EXCEPTION 'Eligibility outside enrolment period' USING ERRCODE='22023'; END IF;
 ELSIF p_data->'validUntil' IS DISTINCT FROM 'null'::jsonb THEN RAISE EXCEPTION 'Negative decision cannot carry validity' USING ERRCODE='22023'; END IF;
 SELECT coalesce(max(seq),0)+1 INTO next_seq FROM cloud_emr.cloud_hmo_eligibility_events WHERE hospital_id=tenant AND enrolment_id=e.id;
 INSERT INTO cloud_emr.cloud_hmo_eligibility_events(hospital_id,id,enrolment_id,seq,decision,source,evidence_reference,notes,valid_until,actor_id) VALUES(tenant,event_id,e.id,next_seq,p_data->>'decision',p_data->>'source',p_data->>'reference',p_data->>'notes',end_date,actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_ELIGIBILITY_ATTESTED','CloudHmoEnrolment',e.id);
 RETURN jsonb_build_object('id',event_id,'enrolmentId',e.id,'decision',p_data->>'decision','externallyVerified',false,'attested',true);
END $$;
CREATE FUNCTION cloud_core.current_hmo_eligibility(p_enrolment text) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_enrolments e JOIN cloud_emr.cloud_hmo_plans p ON p.hospital_id=e.hospital_id AND p.id=e.plan_id JOIN cloud_emr.hmo_companies c ON c.hospital_id=e.hospital_id AND c.id=e.company_id JOIN LATERAL (SELECT x.decision,x.valid_until FROM cloud_emr.cloud_hmo_eligibility_events x WHERE x.hospital_id=e.hospital_id AND x.enrolment_id=e.id ORDER BY seq DESC LIMIT 1) v ON true WHERE e.hospital_id=cloud_core.context_hospital() AND e.id=p_enrolment AND p.active AND c."isActive" AND v.decision='VERIFIED' AND (now() AT TIME ZONE 'Africa/Lagos')::date BETWEEN e.valid_from AND least(e.valid_until,v.valid_until))
$$;
REVOKE ALL ON FUNCTION cloud_core.current_hmo_eligibility(text) FROM PUBLIC;
CREATE FUNCTION cloud_emr.read_hmo_enrolment(p_enrolment text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); e jsonb; history jsonb;
BEGIN
 IF cloud_core.hmo_staff() IS NULL THEN RAISE EXCEPTION 'HMO staff required' USING ERRCODE='42501'; END IF;
 SELECT to_jsonb(x)-'hospital_id' INTO e FROM cloud_emr.cloud_hmo_enrolments x WHERE hospital_id=tenant AND id=p_enrolment;
 IF NOT FOUND THEN RAISE EXCEPTION 'Enrolment not found' USING ERRCODE='P0002'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)-'hospital_id' ORDER BY seq),'[]'::jsonb) INTO history FROM cloud_emr.cloud_hmo_eligibility_events x WHERE hospital_id=tenant AND enrolment_id=p_enrolment;
 RETURN jsonb_build_object('enrolment',e,'history',history,'currentAttestedEligibility',cloud_core.current_hmo_eligibility(p_enrolment),'externallyVerified',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.enrol_hmo_patient(text,text,jsonb),cloud_emr.attest_hmo_eligibility(text,jsonb),cloud_emr.read_hmo_enrolment(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.enrol_hmo_patient(text,text,jsonb),cloud_emr.attest_hmo_eligibility(text,jsonb),cloud_emr.read_hmo_enrolment(text) TO zak_cloud_runtime;
COMMIT;
