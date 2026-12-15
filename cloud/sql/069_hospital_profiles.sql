-- Onboarded hospital configuration with revision and immutable audit. Text branding only.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;
CREATE TABLE cloud_core.hospital_profiles(hospital_id uuid PRIMARY KEY REFERENCES cloud_core.hospitals(id),revision int NOT NULL CHECK(revision>0),profile jsonb NOT NULL,updated_at timestamptz NOT NULL DEFAULT clock_timestamp());
CREATE TABLE cloud_core.hospital_profile_history(hospital_id uuid NOT NULL REFERENCES cloud_core.hospitals(id),revision int NOT NULL CHECK(revision>0),profile jsonb NOT NULL,operator_id uuid NOT NULL REFERENCES cloud_core.platform_operators(id),session_id uuid NOT NULL REFERENCES cloud_core.platform_operator_sessions(id),recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),PRIMARY KEY(hospital_id,revision));
DO $$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['hospital_profiles','hospital_profile_history'] LOOP
 EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY',t);EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY',t);EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC,zak_cloud_runtime,zak_cloud_control,zak_cloud_provision',t);
 EXECUTE format('CREATE POLICY provision_read ON cloud_core.%I FOR SELECT TO zak_cloud_owner USING(cloud_core.provision_connection())',t);EXECUTE format('CREATE POLICY provision_insert ON cloud_core.%I FOR INSERT TO zak_cloud_owner WITH CHECK(cloud_core.provision_connection())',t);
 END LOOP;END $$;
CREATE POLICY profile_update ON cloud_core.hospital_profiles FOR UPDATE TO zak_cloud_owner USING(cloud_core.provision_connection()) WITH CHECK(cloud_core.provision_connection());
CREATE POLICY profile_tenant_read ON cloud_core.hospital_profiles FOR SELECT TO zak_cloud_runtime USING(hospital_id=cloud_core.context_hospital() AND cloud_core.has_membership());
GRANT SELECT ON cloud_core.hospital_profiles TO zak_cloud_runtime;
CREATE FUNCTION cloud_core.configure_onboarded_profile(p_operator uuid,p_session uuid,p_hospital uuid,p_expected int,p_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,cloud_core AS $$
DECLARE actor uuid:=cloud_core.require_provision_operator(p_operator,p_session); rev int;
BEGIN
 IF NOT cloud_core.owned_onboarding(actor,p_hospital) THEN RAISE EXCEPTION 'Hospital not found' USING ERRCODE='P0002';END IF;
 IF p_expected IS NULL OR p_expected<0 OR NOT cloud_core.rehearsal_keys(p_data,ARRAY['displayName','address','email','phone','tagline','primaryColor','timezone']) OR NOT cloud_core.rehearsal_text(p_data,'displayName',200) OR NOT cloud_core.rehearsal_text(p_data,'address',1000) OR NOT cloud_core.rehearsal_text(p_data,'email',254) OR NOT cloud_core.rehearsal_text(p_data,'phone',50) OR NOT cloud_core.rehearsal_text(p_data,'tagline',200) OR coalesce(p_data->>'primaryColor','') !~ '^#[0-9A-Fa-f]{6}$' OR p_data->>'timezone' IS DISTINCT FROM 'Africa/Lagos' THEN RAISE EXCEPTION 'Complete Nigerian hospital profile required' USING ERRCODE='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('cloud:tenant-admin:'||p_hospital::text,0));
 IF NOT EXISTS(SELECT 1 FROM cloud_core.hospitals WHERE id=p_hospital AND status IN ('PROVISIONING','ACTIVE')) THEN RAISE EXCEPTION 'Hospital unavailable' USING ERRCODE='23505';END IF;
 SELECT revision INTO rev FROM cloud_core.hospital_profiles WHERE hospital_id=p_hospital;
 IF coalesce(rev,0)<>p_expected THEN RAISE EXCEPTION 'Profile revision conflict' USING ERRCODE='23505';END IF;
 rev:=p_expected+1;
 INSERT INTO cloud_core.hospital_profiles(hospital_id,revision,profile) VALUES(p_hospital,rev,p_data) ON CONFLICT(hospital_id) DO UPDATE SET revision=excluded.revision,profile=excluded.profile,updated_at=clock_timestamp();
 INSERT INTO cloud_core.hospital_profile_history(hospital_id,revision,profile,operator_id,session_id) VALUES(p_hospital,rev,p_data,actor,p_session);
 RETURN jsonb_build_object('hospitalId',p_hospital,'revision',rev,'profile',p_data);
END $$;
REVOKE ALL ON FUNCTION cloud_core.configure_onboarded_profile(uuid,uuid,uuid,int,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.configure_onboarded_profile(uuid,uuid,uuid,int,jsonb) TO zak_cloud_provision;
COMMIT;
