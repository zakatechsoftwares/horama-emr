BEGIN;
SET LOCAL ROLE zak_cloud_owner;
ALTER TABLE cloud_core.horama_merchant_reconfirm_limits ADD COLUMN last_factor_counter bigint NOT NULL DEFAULT -1;
GRANT UPDATE(last_factor_counter) ON cloud_core.horama_merchant_reconfirm_limits TO zak_horama_api;
COMMIT;
