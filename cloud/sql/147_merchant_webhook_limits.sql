BEGIN;
SET LOCAL ROLE zak_cloud_owner;
-- Shared across replicas. Fixed-size, non-identifying slots bound storage even
-- for arbitrary unknown UUIDs. Collisions share a budget conservatively.
CREATE TABLE cloud_core.merchant_webhook_buckets(
 slot integer PRIMARY KEY CHECK(slot BETWEEN 0 AND 131071),
 started timestamptz NOT NULL, hits integer NOT NULL);
REVOKE ALL ON cloud_core.merchant_webhook_buckets FROM PUBLIC,zak_horama_api;
CREATE FUNCTION cloud_core.merchant_webhook_allow(client_key text, endpoint uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k int; n int; t timestamptz;
BEGIN
 IF client_key IS NULL OR length(client_key) NOT BETWEEN 1 AND 64 OR endpoint IS NULL THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY[hashtext(client_key)&65535,65536+(hashtext(endpoint::text)&65535)] LOOP
   t:=clock_timestamp();
   INSERT INTO cloud_core.merchant_webhook_buckets AS b VALUES(k,t,1)
   ON CONFLICT(slot) DO UPDATE SET
    started=CASE WHEN b.started<=t-interval '1 minute' THEN t ELSE b.started END,
    hits=CASE WHEN b.started<=t-interval '1 minute' THEN 1 ELSE least(b.hits+1,181) END
   RETURNING hits INTO n;
   IF n>(CASE WHEN k<65536 THEN 180 ELSE 60 END) THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION cloud_core.merchant_webhook_allow(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.merchant_webhook_allow(text,uuid) TO zak_horama_api;
COMMIT;
