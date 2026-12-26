BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.horama_merchant_reconfirm_limits
 ADD COLUMN factor_binding text CHECK(length(factor_binding)=64),
 ADD COLUMN enrolled_at timestamptz;
GRANT UPDATE(factor_binding,enrolled_at) ON cloud_core.horama_merchant_reconfirm_limits TO zak_horama_api;
COMMIT;
