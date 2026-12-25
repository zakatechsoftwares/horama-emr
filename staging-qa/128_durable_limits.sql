-- 128: durable sign-in throttle and sign-up verification (survive restarts, shared by every replica).
-- Replaces in-memory state in packages/emr-backend/src/lib/loginThrottle.ts and cloud/server/signup-verification.cjs.
-- Tables are reachable only through the SECURITY DEFINER functions below (RLS forced; owner policies need a view flag).
-- No clinical, billing or Enterprise data is touched. Stored values are SHA-256 hex digests, never typed IDs, emails or codes.
BEGIN;
SET LOCAL ROLE zak_cloud_owner;

CREATE TABLE cloud_core.login_throttle(
 hospital_id uuid NOT NULL,
 account text NOT NULL CHECK(account ~ '^([0-9a-f]{64}|\*)$'),  -- '*' is the hospital-wide count
 failures integer NOT NULL DEFAULT 0 CHECK(failures >= 0),
 since timestamptz NOT NULL,
 paused_until timestamptz,
 PRIMARY KEY(hospital_id, account)
);
CREATE TABLE cloud_core.signup_limits(
 bucket text PRIMARY KEY CHECK(bucket ~ '^((post|source|cooldown|email):[0-9a-f]{64}|mail)$'),
 used integer NOT NULL CHECK(used >= 0),
 until timestamptz NOT NULL
);
CREATE TABLE cloud_core.signup_challenges(
 id text PRIMARY KEY CHECK(id ~ '^[0-9a-f]{48}$'),
 kind text NOT NULL CHECK(kind IN ('CODE','REVIEW')),
 fields jsonb NOT NULL CHECK(jsonb_typeof(fields) = 'object' AND length(fields::text) <= 2000),
 code_hash text CHECK(code_hash IS NULL OR code_hash ~ '^[0-9a-f]{64}$'),
 attempts_left integer CHECK(attempts_left IS NULL OR attempts_left BETWEEN 0 AND 5),
 until timestamptz NOT NULL,
 CHECK((kind = 'CODE') = (code_hash IS NOT NULL AND attempts_left IS NOT NULL))
);
CREATE INDEX signup_challenges_until ON cloud_core.signup_challenges(until);
CREATE INDEX signup_limits_until ON cloud_core.signup_limits(until);

DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['login_throttle','signup_limits','signup_challenges'] LOOP
  EXECUTE format('ALTER TABLE cloud_core.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE cloud_core.%I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('REVOKE ALL ON cloud_core.%I FROM PUBLIC', t);
  EXECUTE format('CREATE POLICY durable_limits ON cloud_core.%I FOR ALL TO zak_cloud_owner
   USING (current_setting(''zakatech.view'', true) = ''durable-limits'')
   WITH CHECK (current_setting(''zakatech.view'', true) = ''durable-limits'')', t);
 END LOOP;
END $$;

-- Sign-in: 5 wrong passwords per account in 15 minutes pause that account 15 minutes;
-- 100 across the hospital pause the hospital 5 minutes. A correct password clears the account count.
CREATE FUNCTION cloud_core.horama_login_wait(account_hash text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cloud_core AS $$
DECLARE h uuid := cloud_core.context_hospital(); prior text := current_setting('zakatech.view', true); w integer;
BEGIN
 IF h IS NULL OR account_hash !~ '^[0-9a-f]{64}$' THEN RETURN 0; END IF;
 PERFORM set_config('zakatech.view', 'durable-limits', true);
 SELECT coalesce(ceil(extract(epoch FROM max(paused_until) - clock_timestamp())), 0)::integer INTO w
  FROM cloud_core.login_throttle WHERE hospital_id = h AND account IN (account_hash, '*') AND paused_until > clock_timestamp();
 PERFORM set_config('zakatech.view', coalesce(prior, ''), true);
 RETURN greatest(w, 0);
END $$;

CREATE FUNCTION cloud_core.horama_login_failed(account_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cloud_core AS $$
DECLARE h uuid := cloud_core.context_hospital(); prior text := current_setting('zakatech.view', true);
 n timestamptz := clock_timestamp(); r record;
BEGIN
 IF h IS NULL OR account_hash !~ '^[0-9a-f]{64}$' THEN RETURN; END IF;
 PERFORM set_config('zakatech.view', 'durable-limits', true);
 FOR r IN SELECT * FROM (VALUES (account_hash, 5, interval '15 minutes'), ('*', 100, interval '5 minutes')) v(acc, cap, pause) LOOP
  INSERT INTO cloud_core.login_throttle AS t(hospital_id, account, failures, since)
   VALUES (h, r.acc, 1, n)
   ON CONFLICT (hospital_id, account) DO UPDATE SET
    failures = CASE WHEN n - t.since > interval '15 minutes' AND (t.paused_until IS NULL OR n >= t.paused_until) THEN 1 ELSE t.failures + 1 END,
    since    = CASE WHEN n - t.since > interval '15 minutes' AND (t.paused_until IS NULL OR n >= t.paused_until) THEN n ELSE t.since END;
  UPDATE cloud_core.login_throttle SET paused_until = n + r.pause, failures = 0, since = n
   WHERE hospital_id = h AND account = r.acc AND failures >= r.cap;
 END LOOP;
 -- Housekeeping: forget long-finished windows.
 DELETE FROM cloud_core.login_throttle WHERE hospital_id = h AND since < n - interval '1 day'
  AND (paused_until IS NULL OR paused_until < n);
 PERFORM set_config('zakatech.view', coalesce(prior, ''), true);
END $$;

CREATE FUNCTION cloud_core.horama_login_ok(account_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cloud_core AS $$
DECLARE h uuid := cloud_core.context_hospital(); prior text := current_setting('zakatech.view', true);
BEGIN
 IF h IS NULL OR account_hash !~ '^[0-9a-f]{64}$' THEN RETURN; END IF;
 PERFORM set_config('zakatech.view', 'durable-limits', true);
 -- A correct password clears the count but never lifts a pause already in force.
 DELETE FROM cloud_core.login_throttle WHERE hospital_id = h AND account = account_hash
  AND (paused_until IS NULL OR paused_until <= clock_timestamp());
 PERFORM set_config('zakatech.view', coalesce(prior, ''), true);
END $$;

-- Sign-up: fixed-window counters. Returns true and counts the request when under the cap.
CREATE FUNCTION cloud_core.signup_allow(bucket_key text, cap integer, seconds integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cloud_core AS $$
DECLARE prior text := current_setting('zakatech.view', true); n timestamptz := clock_timestamp(); ok boolean;
BEGIN
 IF bucket_key !~ '^((post|source|cooldown|email):[0-9a-f]{64}|mail)$' OR cap NOT BETWEEN 1 AND 1000
    OR seconds NOT BETWEEN 1 AND 86400 THEN RAISE EXCEPTION 'invalid limit' USING ERRCODE = '22023'; END IF;
 PERFORM set_config('zakatech.view', 'durable-limits', true);
 INSERT INTO cloud_core.signup_limits AS l(bucket, used, until) VALUES (bucket_key, 1, n + make_interval(secs => seconds))
  ON CONFLICT (bucket) DO UPDATE SET
   used  = CASE WHEN l.until <= n THEN 1 ELSE l.used + 1 END,
   until = CASE WHEN l.until <= n THEN n + make_interval(secs => seconds) ELSE l.until END
  RETURNING used <= cap INTO ok;
 DELETE FROM cloud_core.signup_limits WHERE until < n - interval '1 hour';
 PERFORM set_config('zakatech.view', coalesce(prior, ''), true);
 RETURN ok;
END $$;

CREATE FUNCTION cloud_core.signup_challenge_put(challenge text, challenge_kind text, details jsonb, hash text, seconds integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cloud_core AS $$
DECLARE prior text := current_setting('zakatech.view', true); n timestamptz := clock_timestamp();
BEGIN
 IF seconds NOT BETWEEN 60 AND 3600 THEN RAISE EXCEPTION 'invalid expiry' USING ERRCODE = '22023'; END IF;
 PERFORM set_config('zakatech.view', 'durable-limits', true);
 DELETE FROM cloud_core.signup_challenges WHERE until < n;
 INSERT INTO cloud_core.signup_challenges(id, kind, fields, code_hash, attempts_left, until)
  VALUES (challenge, challenge_kind, details, hash, CASE WHEN challenge_kind = 'CODE' THEN 5 END, n + make_interval(secs => seconds));
 PERFORM set_config('zakatech.view', coalesce(prior, ''), true);
END $$;

-- Single use: a matching code (or a review key) deletes the challenge and returns its details, once.
-- Returns {"fields": …}, {"incorrect": true} (attempts remain) or {"invalid": true}.
CREATE FUNCTION cloud_core.signup_challenge_take(challenge text, challenge_kind text, hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, cloud_core AS $$
DECLARE prior text := current_setting('zakatech.view', true); c cloud_core.signup_challenges; result jsonb;
BEGIN
 PERFORM set_config('zakatech.view', 'durable-limits', true);
 SELECT * INTO c FROM cloud_core.signup_challenges WHERE id = challenge FOR UPDATE;
 IF NOT FOUND OR c.until <= clock_timestamp() OR c.kind IS DISTINCT FROM challenge_kind THEN
  result := '{"invalid": true}';
 ELSIF c.kind = 'CODE' AND c.code_hash IS DISTINCT FROM hash THEN
  IF c.attempts_left <= 1 THEN
   DELETE FROM cloud_core.signup_challenges WHERE id = challenge; result := '{"invalid": true}';
  ELSE
   UPDATE cloud_core.signup_challenges SET attempts_left = attempts_left - 1 WHERE id = challenge; result := '{"incorrect": true}';
  END IF;
 ELSE
  DELETE FROM cloud_core.signup_challenges WHERE id = challenge;
  result := jsonb_build_object('fields', c.fields);
 END IF;
 PERFORM set_config('zakatech.view', coalesce(prior, ''), true);
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION cloud_core.horama_login_wait(text), cloud_core.horama_login_failed(text), cloud_core.horama_login_ok(text),
 cloud_core.signup_allow(text, integer, integer), cloud_core.signup_challenge_put(text, text, jsonb, text, integer),
 cloud_core.signup_challenge_take(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_login_wait(text), cloud_core.horama_login_failed(text), cloud_core.horama_login_ok(text)
 TO zak_horama_api;
GRANT EXECUTE ON FUNCTION cloud_core.signup_allow(text, integer, integer), cloud_core.signup_challenge_put(text, text, jsonb, text, integer),
 cloud_core.signup_challenge_take(text, text, text) TO zak_cloud_provision;
COMMIT;
