-- HMO company and plan configuration candidate. No enrolment, authorization or claims.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE FUNCTION cloud_core.hmo_admin() RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
 SELECT u.id FROM cloud_core.staff_links l
 JOIN cloud_core.memberships m ON m.hospital_id=l.hospital_id AND m.identity_id=l.identity_id
 JOIN cloud_core.identities i ON i.id=l.identity_id
 JOIN cloud_core.sessions s ON s.identity_id=i.id AND s.id=cloud_core.context_session()
 JOIN cloud_core.hospitals h ON h.id=l.hospital_id
 JOIN cloud_emr.users u ON u.hospital_id=l.hospital_id AND u.id=l.staff_id
 WHERE l.hospital_id=cloud_core.context_hospital() AND l.identity_id=cloud_core.context_identity()
 AND m.active AND i.active AND s.revoked_at IS NULL AND s.expires_at>now() AND h.status='ACTIVE'
 AND m.role='HOSPITAL_ADMIN' AND u."isActive" AND u.role IN ('ADMIN','PROPRIETOR')
$$;
REVOKE ALL ON FUNCTION cloud_core.hmo_admin() FROM PUBLIC;
ALTER TABLE cloud_emr.hmo_companies ADD COLUMN cloud_code text,ADD COLUMN cloud_revision integer CHECK(cloud_revision>0);
ALTER TABLE cloud_emr.hmo_companies ADD CHECK(cloud_code IS NULL OR (cloud_code ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$' AND cloud_revision IS NOT NULL AND length(trim(name)) BETWEEN 1 AND 200));
CREATE UNIQUE INDEX cloud_hmo_code ON cloud_emr.hmo_companies(hospital_id,cloud_code) WHERE cloud_code IS NOT NULL;
CREATE UNIQUE INDEX cloud_hmo_name ON cloud_emr.hmo_companies(hospital_id,lower(trim(name))) WHERE cloud_code IS NOT NULL;
CREATE TABLE cloud_emr.cloud_hmo_plans(
 hospital_id uuid NOT NULL,id text NOT NULL,company_id text NOT NULL,code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9_-]{1,39}$'),name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
 verification_mode text NOT NULL CHECK(verification_mode IN ('MANUAL','PORTAL','API','BATCH')),authorization_required boolean NOT NULL,
 active boolean NOT NULL DEFAULT true, revision int NOT NULL DEFAULT 1 CHECK(revision>0),created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,company_id,code),
 FOREIGN KEY(hospital_id,company_id) REFERENCES cloud_emr.hmo_companies(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_hmo_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_hmo_plans FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_hmo_plans FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_company_admin_read ON cloud_emr.hmo_companies FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_code IS NOT NULL AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_company_admin_insert ON cloud_emr.hmo_companies FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_code IS NOT NULL AND cloud_revision=1 AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_company_admin_update ON cloud_emr.hmo_companies FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_code IS NOT NULL AND cloud_core.hmo_admin() IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_code IS NOT NULL AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_plan_admin_read ON cloud_emr.cloud_hmo_plans FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_plan_admin_insert ON cloud_emr.cloud_hmo_plans FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND revision=1 AND cloud_core.hmo_admin() IS NOT NULL AND EXISTS(SELECT 1 FROM cloud_emr.hmo_companies c WHERE c.hospital_id=cloud_hmo_plans.hospital_id AND c.id=cloud_hmo_plans.company_id AND c.cloud_code IS NOT NULL AND c."isActive"));
CREATE POLICY hmo_plan_admin_update ON cloud_emr.cloud_hmo_plans FOR UPDATE TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL) WITH CHECK(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE TABLE cloud_emr.cloud_hmo_config_history(
 hospital_id uuid NOT NULL,id text NOT NULL,company_id text NOT NULL,plan_id text,actor_id text NOT NULL,operation text NOT NULL CHECK(operation IN ('COMPANY_CREATED','COMPANY_UPDATED','PLAN_CREATED','PLAN_UPDATED')),before_config jsonb,after_config jsonb NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),
 FOREIGN KEY(hospital_id,company_id) REFERENCES cloud_emr.hmo_companies(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,plan_id) REFERENCES cloud_emr.cloud_hmo_plans(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT
);
ALTER TABLE cloud_emr.cloud_hmo_config_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_hmo_config_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_hmo_config_history FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_history_read ON cloud_emr.cloud_hmo_config_history FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_admin() IS NOT NULL);
CREATE POLICY hmo_history_insert ON cloud_emr.cloud_hmo_config_history FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND actor_id=cloud_core.hmo_admin());
CREATE POLICY hmo_config_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.hmo_admin() AND action IN ('HMO_COMPANY_CONFIGURED','HMO_PLAN_CONFIGURED') AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.configure_hmo_company(p_id text,p_revision int,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); old cloud_emr.hmo_companies%ROWTYPE; result jsonb; before_value jsonb; cid text; op text; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized active hospital administrator required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(p_data,ARRAY['code','name','contactEmail','whatsappNumber','active']) OR NOT cloud_core.rehearsal_text(p_data,'name',200) OR coalesce(p_data->>'code','') !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$' OR jsonb_typeof(p_data->'active') IS DISTINCT FROM 'boolean' OR (p_data->'contactEmail'<>'null'::jsonb AND (jsonb_typeof(p_data->'contactEmail')<>'string' OR length(p_data->>'contactEmail')>254 OR p_data->>'contactEmail' !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')) OR (p_data->'whatsappNumber'<>'null'::jsonb AND (jsonb_typeof(p_data->'whatsappNumber')<>'string' OR p_data->>'whatsappNumber' !~ '^[+][1-9][0-9]{6,14}$')) THEN RAISE EXCEPTION 'Invalid company configuration' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 IF p_id IS NULL THEN
  IF p_revision IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Creation revision must be zero' USING ERRCODE='22023'; END IF;
  cid:=gen_random_uuid()::text;op:='COMPANY_CREATED';
  INSERT INTO cloud_emr.hmo_companies(hospital_id,id,cloud_code,cloud_revision,name,"contactEmail","whatsappNumber","isActive","updatedAt") VALUES(tenant,cid,p_data->>'code',1,trim(p_data->>'name'),p_data->>'contactEmail',p_data->>'whatsappNumber',(p_data->>'active')::boolean,now() AT TIME ZONE 'UTC');
 ELSE
  SELECT * INTO old FROM cloud_emr.hmo_companies WHERE hospital_id=tenant AND id=p_id AND cloud_code IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Company not found' USING ERRCODE='P0002'; END IF;
  IF old.cloud_revision IS DISTINCT FROM p_revision OR old.cloud_code IS DISTINCT FROM p_data->>'code' THEN RAISE EXCEPTION 'Stale revision or immutable company code' USING ERRCODE='23505'; END IF;
  IF (p_data->>'active')::boolean=false AND EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_plans WHERE hospital_id=tenant AND company_id=p_id AND active) THEN RAISE EXCEPTION 'Deactivate active plans first' USING ERRCODE='23505'; END IF;
  cid:=p_id;op:='COMPANY_UPDATED';before_value:=to_jsonb(old)-'hospital_id';
  UPDATE cloud_emr.hmo_companies SET name=trim(p_data->>'name'),"contactEmail"=p_data->>'contactEmail',"whatsappNumber"=p_data->>'whatsappNumber',"isActive"=(p_data->>'active')::boolean,cloud_revision=cloud_revision+1,"updatedAt"=now() AT TIME ZONE 'UTC' WHERE hospital_id=tenant AND id=cid AND cloud_revision=p_revision;
  GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Company revision conflict' USING ERRCODE='23505';END IF;
 END IF;
 SELECT to_jsonb(c)-'hospital_id' INTO result FROM cloud_emr.hmo_companies c WHERE hospital_id=tenant AND id=cid;
 INSERT INTO cloud_emr.cloud_hmo_config_history(hospital_id,id,company_id,actor_id,operation,before_config,after_config) VALUES(tenant,gen_random_uuid()::text,cid,actor,op,before_value,result);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_COMPANY_CONFIGURED','HmoCompany',cid);
 RETURN result;
END $$;
CREATE FUNCTION cloud_emr.configure_hmo_plan(p_company text,p_id text,p_revision int,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); old cloud_emr.cloud_hmo_plans%ROWTYPE; enabled boolean; pid text; op text; before_value jsonb; result jsonb; n int;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized active hospital administrator required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(p_data,ARRAY['code','name','verificationMode','authorizationRequired','active']) OR NOT cloud_core.rehearsal_text(p_data,'name',200) OR coalesce(p_data->>'code','') !~ '^[A-Z0-9][A-Z0-9_-]{1,39}$' OR coalesce(p_data->>'verificationMode','') NOT IN ('MANUAL','PORTAL','API','BATCH') OR jsonb_typeof(p_data->'authorizationRequired') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p_data->'active') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'Invalid plan configuration' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT "isActive" INTO enabled FROM cloud_emr.hmo_companies WHERE hospital_id=tenant AND id=p_company AND cloud_code IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Company not found' USING ERRCODE='P0002'; END IF;
 IF NOT enabled AND (p_id IS NULL OR (p_data->>'active')::boolean) THEN RAISE EXCEPTION 'Inactive company' USING ERRCODE='23505'; END IF;
 IF p_id IS NULL THEN
  IF p_revision IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Creation revision must be zero' USING ERRCODE='22023'; END IF;
  pid:=gen_random_uuid()::text;op:='PLAN_CREATED';
  INSERT INTO cloud_emr.cloud_hmo_plans(hospital_id,id,company_id,code,name,verification_mode,authorization_required,active) VALUES(tenant,pid,p_company,p_data->>'code',trim(p_data->>'name'),p_data->>'verificationMode',(p_data->>'authorizationRequired')::boolean,(p_data->>'active')::boolean);
 ELSE
  SELECT * INTO old FROM cloud_emr.cloud_hmo_plans WHERE hospital_id=tenant AND id=p_id AND company_id=p_company;
  IF NOT FOUND THEN RAISE EXCEPTION 'Plan not found' USING ERRCODE='P0002'; END IF;
  IF old.revision IS DISTINCT FROM p_revision OR old.code IS DISTINCT FROM p_data->>'code' THEN RAISE EXCEPTION 'Stale revision or immutable plan code' USING ERRCODE='23505'; END IF;
  pid:=p_id;op:='PLAN_UPDATED';before_value:=to_jsonb(old)-'hospital_id';
  UPDATE cloud_emr.cloud_hmo_plans SET name=trim(p_data->>'name'),verification_mode=p_data->>'verificationMode',authorization_required=(p_data->>'authorizationRequired')::boolean,active=(p_data->>'active')::boolean,revision=revision+1,updated_at=clock_timestamp() WHERE hospital_id=tenant AND id=pid AND revision=p_revision;
  GET DIAGNOSTICS n=ROW_COUNT;IF n<>1 THEN RAISE EXCEPTION 'Plan revision conflict' USING ERRCODE='23505';END IF;
 END IF;
 SELECT to_jsonb(p)-'hospital_id' INTO result FROM cloud_emr.cloud_hmo_plans p WHERE hospital_id=tenant AND id=pid;
 INSERT INTO cloud_emr.cloud_hmo_config_history(hospital_id,id,company_id,plan_id,actor_id,operation,before_config,after_config) VALUES(tenant,gen_random_uuid()::text,p_company,pid,actor,op,before_value,result);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_PLAN_CONFIGURED','CloudHmoPlan',pid);
 RETURN result;
END $$;
CREATE FUNCTION cloud_emr.list_hmo_configuration() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); companies jsonb; plans jsonb;
BEGIN
 IF cloud_core.hmo_admin() IS NULL THEN RAISE EXCEPTION 'Authorized administrator required' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(c)-'hospital_id' ORDER BY name,id),'[]'::jsonb) INTO companies FROM cloud_emr.hmo_companies c WHERE hospital_id=tenant AND cloud_code IS NOT NULL;
 SELECT coalesce(jsonb_agg(to_jsonb(p)-'hospital_id' ORDER BY company_id,code),'[]'::jsonb) INTO plans FROM cloud_emr.cloud_hmo_plans p WHERE hospital_id=tenant;
 RETURN jsonb_build_object('companies',companies,'plans',plans,'verificationPerformed',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.configure_hmo_company(text,int,jsonb),cloud_emr.configure_hmo_plan(text,text,int,jsonb),cloud_emr.list_hmo_configuration() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.configure_hmo_company(text,int,jsonb),cloud_emr.configure_hmo_plan(text,text,int,jsonb),cloud_emr.list_hmo_configuration() TO zak_cloud_runtime;
COMMIT;
