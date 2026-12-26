BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.horama_merchant_connections
 DROP CONSTRAINT horama_merchant_connections_encrypted_credential_check,
 ADD CHECK(encrypted_credential ~ '^v[12]\.' AND length(encrypted_credential)<=2048),
 DROP CONSTRAINT horama_sandbox_webhook_shape,
 ADD CONSTRAINT horama_sandbox_webhook_shape CHECK(
   (webhook_endpoint_id IS NULL AND webhook_hospital_code IS NULL AND webhook_encrypted_secret IS NULL AND webhook_configured_at IS NULL)
   OR (webhook_endpoint_id IS NOT NULL AND webhook_hospital_code IS NOT NULL AND webhook_hospital_code ~ '^[a-z0-9][a-z0-9-]{1,62}$' AND webhook_configured_at IS NOT NULL AND
     ((provider='MONNIFY' AND webhook_encrypted_secret IS NULL)
      OR (provider IN ('PAYSTACK','FLUTTERWAVE') AND webhook_encrypted_secret IS NOT NULL AND webhook_encrypted_secret ~ '^v[12]\.' AND length(webhook_encrypted_secret)<=2048))));
CREATE TABLE cloud_core.merchant_factors(
 hospital_id uuid NOT NULL, actor_id text NOT NULL,
 binding text UNIQUE NOT NULL CHECK(length(binding)=64),
 ciphertext text NOT NULL CHECK(ciphertext LIKE 'v2.%'),
 PRIMARY KEY(hospital_id,actor_id),
 FOREIGN KEY(hospital_id,actor_id) REFERENCES cloud_emr.users(hospital_id,id)
);
CREATE TABLE cloud_core.merchant_factor_history(
 hospital_id uuid NOT NULL,actor_id text NOT NULL,binding text NOT NULL,
 action text NOT NULL CHECK(action IN ('PROVISION','ACTIVATE','REVOKE','ROTATE')),
 operator_name text NOT NULL DEFAULT session_user, occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX merchant_factor_once ON cloud_core.merchant_factor_history(binding) WHERE action='PROVISION';
ALTER TABLE cloud_core.merchant_factors ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.merchant_factors FORCE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.merchant_factor_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE cloud_core.merchant_factor_history FORCE ROW LEVEL SECURITY;
REVOKE ALL ON cloud_core.merchant_factors,cloud_core.merchant_factor_history FROM PUBLIC,zak_horama_api;
-- PostgreSQL requires one UPDATE privilege for FOR SHARE. No UPDATE policy.
GRANT SELECT,UPDATE(actor_id) ON cloud_core.merchant_factors TO zak_horama_api;
CREATE POLICY factor_read ON cloud_core.merchant_factors FOR SELECT TO zak_horama_api USING(hospital_id=cloud_core.context_hospital());
CREATE POLICY factor_lock ON cloud_core.merchant_factors FOR UPDATE TO zak_horama_api USING(hospital_id=cloud_core.context_hospital()) WITH CHECK(false);
CREATE POLICY factor_log ON cloud_core.merchant_factor_history FOR INSERT TO zak_cloud_owner WITH CHECK(true);
CREATE FUNCTION cloud_core.log_factor_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' THEN
   INSERT INTO cloud_core.merchant_factor_history(hospital_id,actor_id,binding,action) VALUES(OLD.hospital_id,OLD.actor_id,OLD.binding,'REVOKE');
 ELSIF TG_TABLE_NAME='horama_merchant_reconfirm_limits' THEN
   INSERT INTO cloud_core.merchant_factor_history(hospital_id,actor_id,binding,action) VALUES(NEW.hospital_id,NEW.actor_id,NEW.factor_binding,'ACTIVATE');
 ELSE
   INSERT INTO cloud_core.merchant_factor_history(hospital_id,actor_id,binding,action)
    VALUES(NEW.hospital_id,NEW.actor_id,NEW.binding,CASE WHEN TG_OP='INSERT' THEN 'PROVISION' ELSE 'ROTATE' END);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION cloud_core.log_factor_change() FROM PUBLIC;
CREATE TRIGGER factor_changes AFTER INSERT OR DELETE OR UPDATE ON cloud_core.merchant_factors FOR EACH ROW EXECUTE FUNCTION cloud_core.log_factor_change();
CREATE TRIGGER factor_activation AFTER UPDATE OF factor_binding ON cloud_core.horama_merchant_reconfirm_limits
 FOR EACH ROW WHEN (NEW.factor_binding IS DISTINCT FROM OLD.factor_binding) EXECUTE FUNCTION cloud_core.log_factor_change();
COMMIT;
