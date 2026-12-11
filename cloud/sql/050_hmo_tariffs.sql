-- Versioned NGN HMO tariffs; no charges or authorization inferred from a tariff.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_emr.cloud_hmo_tariffs(
 hospital_id uuid NOT NULL,id text NOT NULL,plan_id text NOT NULL,company_id text NOT NULL,service_id text NOT NULL,
 effective_from date NOT NULL,effective_until date NOT NULL CHECK(effective_until>=effective_from),
 currency text NOT NULL DEFAULT 'NGN' CHECK(currency='NGN'),gross_amount numeric(12,2) NOT NULL CHECK(gross_amount>0),
 covered_amount numeric(12,2) NOT NULL CHECK(covered_amount>=0),copay_amount numeric(12,2) NOT NULL CHECK(copay_amount>=0),
 authorization_required boolean NOT NULL,contract_reference text NOT NULL CHECK(length(trim(contract_reference)) BETWEEN 1 AND 250),
 created_by text NOT NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(hospital_id,id),UNIQUE(hospital_id,id,plan_id,company_id,service_id),
 FOREIGN KEY(hospital_id,plan_id,company_id) REFERENCES cloud_emr.cloud_hmo_plans(hospital_id,id,company_id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,service_id) REFERENCES cloud_emr.services(hospital_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(hospital_id,created_by) REFERENCES cloud_emr.users(hospital_id,id) ON DELETE RESTRICT,
 CHECK(covered_amount+copay_amount=gross_amount)
);
CREATE INDEX hmo_tariff_lookup ON cloud_emr.cloud_hmo_tariffs(hospital_id,plan_id,service_id,effective_from,effective_until);
ALTER TABLE cloud_emr.cloud_hmo_tariffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_emr.cloud_hmo_tariffs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_emr.cloud_hmo_tariffs FROM PUBLIC,zak_cloud_runtime,zak_cloud_control;
CREATE POLICY hmo_tariff_read ON cloud_emr.cloud_hmo_tariffs FOR SELECT TO zak_cloud_owner USING(hospital_id=cloud_core.context_hospital() AND cloud_core.hmo_staff() IS NOT NULL);
CREATE POLICY hmo_tariff_insert ON cloud_emr.cloud_hmo_tariffs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND created_by=cloud_core.hmo_admin());
CREATE POLICY hmo_tariff_audit ON cloud_emr.audit_logs FOR INSERT TO zak_cloud_owner WITH CHECK(hospital_id=cloud_core.context_hospital() AND "userId"=cloud_core.hmo_admin() AND action='HMO_TARIFF_CONFIGURED' AND "entityId" IS NOT NULL);
CREATE FUNCTION cloud_emr.configure_hmo_tariff(p_plan text,p_service text,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); actor text:=cloud_core.hmo_admin(); p cloud_emr.cloud_hmo_plans%ROWTYPE; tid text:=gen_random_uuid()::text; start_date date; end_date date; gross numeric; covered numeric; copay numeric; k text;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION 'Authorized hospital administrator required' USING ERRCODE='42501'; END IF;
 IF NOT cloud_core.rehearsal_keys(p_data,ARRAY['effectiveFrom','effectiveUntil','gross','covered','copay','authorizationRequired','contractReference']) OR NOT cloud_core.rehearsal_text(p_data,'contractReference',250) OR jsonb_typeof(p_data->'authorizationRequired') IS DISTINCT FROM 'boolean' OR coalesce(p_data->>'effectiveFrom','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(p_data->>'effectiveUntil','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RAISE EXCEPTION 'Explicit tariff and validity required' USING ERRCODE='22023'; END IF;
 FOREACH k IN ARRAY ARRAY['gross','covered','copay'] LOOP
  IF jsonb_typeof(p_data->k) IS DISTINCT FROM 'string' OR coalesce(p_data->>k,'') !~ '^[0-9]{1,10}([.][0-9]{1,2})?$' THEN RAISE EXCEPTION 'Exact decimal money required' USING ERRCODE='22023'; END IF;
 END LOOP;
 start_date:=(p_data->>'effectiveFrom')::date;end_date:=(p_data->>'effectiveUntil')::date;gross:=(p_data->>'gross')::numeric;covered:=(p_data->>'covered')::numeric;copay:=(p_data->>'copay')::numeric;
 IF start_date>end_date OR gross<=0 OR gross<>covered+copay THEN RAISE EXCEPTION 'Inconsistent coverage or dates' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text||':hmo-config',0));
 SELECT x.* INTO p FROM cloud_emr.cloud_hmo_plans x JOIN cloud_emr.hmo_companies c ON c.hospital_id=x.hospital_id AND c.id=x.company_id WHERE x.hospital_id=tenant AND x.id=p_plan AND x.active AND c."isActive";
 IF NOT FOUND THEN RAISE EXCEPTION 'Active plan not found' USING ERRCODE='P0002'; END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND "isActive") THEN RAISE EXCEPTION 'Active catalog service required' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=p_plan AND service_id=p_service AND effective_from<=end_date AND effective_until>=start_date) THEN RAISE EXCEPTION 'Overlapping tariff period' USING ERRCODE='23505'; END IF;
 INSERT INTO cloud_emr.cloud_hmo_tariffs(hospital_id,id,plan_id,company_id,service_id,effective_from,effective_until,gross_amount,covered_amount,copay_amount,authorization_required,contract_reference,created_by) VALUES(tenant,tid,p.id,p.company_id,p_service,start_date,end_date,gross,covered,copay,(p_data->>'authorizationRequired')::boolean,p_data->>'contractReference',actor);
 INSERT INTO cloud_emr.audit_logs(hospital_id,id,"userId",action,entity,"entityId") VALUES(tenant,gen_random_uuid()::text,actor,'HMO_TARIFF_CONFIGURED','CloudHmoTariff',tid);
 RETURN jsonb_build_object('id',tid,'planId',p.id,'serviceId',p_service,'gross',gross::numeric(12,2)::text,'covered',covered::numeric(12,2)::text,'copay',copay::numeric(12,2)::text,'currency','NGN');
END $$;
CREATE FUNCTION cloud_emr.quote_hmo_service(p_enrolment text,p_service text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core,cloud_emr AS $$
DECLARE tenant uuid:=cloud_core.context_hospital(); e cloud_emr.cloud_hmo_enrolments%ROWTYPE; t cloud_emr.cloud_hmo_tariffs%ROWTYPE; plan_auth boolean; today date:=(now() AT TIME ZONE 'Africa/Lagos')::date;
BEGIN
 IF cloud_core.hmo_staff() IS NULL THEN RAISE EXCEPTION 'HMO staff required' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM cloud_emr.cloud_hmo_enrolments WHERE hospital_id=tenant AND id=p_enrolment;
 IF NOT FOUND THEN RAISE EXCEPTION 'Enrolment not found' USING ERRCODE='P0002'; END IF;
 IF NOT cloud_core.current_hmo_eligibility(e.id) THEN RAISE EXCEPTION 'Current eligibility attestation required' USING ERRCODE='23505'; END IF;
 SELECT authorization_required INTO plan_auth FROM cloud_emr.cloud_hmo_plans WHERE hospital_id=tenant AND id=e.plan_id AND active;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM cloud_emr.services WHERE hospital_id=tenant AND id=p_service AND "isActive") THEN RAISE EXCEPTION 'Active plan and service required' USING ERRCODE='22023'; END IF;
 SELECT * INTO t FROM cloud_emr.cloud_hmo_tariffs WHERE hospital_id=tenant AND plan_id=e.plan_id AND service_id=p_service AND today BETWEEN effective_from AND effective_until;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','TARIFF_REVIEW_REQUIRED','clinicalGate',false,'chargeCreated',false); END IF;
 RETURN jsonb_build_object('status','QUOTE_ONLY','tariffId',t.id,'enrolmentId',e.id,'serviceId',p_service,'gross',t.gross_amount::text,'covered',t.covered_amount::text,'copay',t.copay_amount::text,'currency','NGN','authorizationRequired',plan_auth OR t.authorization_required,'clinicalGate',false,'chargeCreated',false);
END $$;
REVOKE ALL ON FUNCTION cloud_emr.configure_hmo_tariff(text,text,jsonb),cloud_emr.quote_hmo_service(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_emr.configure_hmo_tariff(text,text,jsonb),cloud_emr.quote_hmo_service(text,text) TO zak_cloud_runtime;
COMMIT;
