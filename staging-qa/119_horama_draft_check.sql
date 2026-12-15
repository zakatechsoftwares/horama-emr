-- 119 — Let the Enterprise (Horama) server's hourly draft clean-up see which old draft
-- consultations a Cloud-only record still points to, so it skips them instead of failing.
--
-- Horama deletes consultation drafts older than 24 hours. A few links to cloud_emr.encounters
-- exist only on Zakatech EMR Cloud (tables made for the Cloud screens, and Cloud-added columns
-- such as appointments.cloud_source_encounter_id). Those links don't cascade, and Horama's
-- server (zak_horama_api) can't read the Cloud-only tables, so one such row made the whole
-- clean-up fail for that hospital.
--
-- cloud_core.horama_encounters_held(ids) returns, from the ids it is given, only those that
-- such a link still points to in the current hospital. It reveals nothing else: no row data,
-- no other hospital. Each blocking table gets a read policy that applies only inside the
-- function (view flag 'horama-draft-check').
--
-- "Blocking link" = a foreign key to cloud_emr.encounters that does not cascade and is either
--   * on a table the Horama server cannot delete from (a Cloud-only table), or
--   * on a Horama table but through a column other than Horama's own "encounterId"
--     (and is RESTRICT / NO ACTION), which Horama's clean-up does not know about.
-- A table added later is not covered until it gets the same policy; the clean-up then logs
-- the failure as before and deletes nothing, so no data is lost.
BEGIN;

CREATE FUNCTION pg_temp.horama_draft_links()
RETURNS TABLE(tbl regclass, enc_col name) LANGUAGE sql STABLE AS $$
  SELECT c.conrelid::regclass,
         (SELECT a.attname FROM unnest(c.conkey, c.confkey) AS k(src, dst)
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.src
            JOIN pg_attribute r ON r.attrelid = c.confrelid AND r.attnum = k.dst
           WHERE r.attname = 'id')
    FROM pg_constraint c
   WHERE c.contype = 'f' AND c.confrelid = 'cloud_emr.encounters'::regclass AND c.confdeltype <> 'c'
     AND (NOT has_table_privilege('zak_horama_api', c.conrelid, 'DELETE')
          OR (c.confdeltype IN ('a','r')
              AND NOT EXISTS (SELECT 1 FROM unnest(c.conkey) k(n)
                                JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n
                               WHERE a.attname = 'encounterId')))
$$;

SET LOCAL ROLE zak_cloud_owner;

DO $$
DECLARE t regclass;
BEGIN
  FOR t IN SELECT DISTINCT tbl FROM pg_temp.horama_draft_links() LOOP
    EXECUTE format(
      'CREATE POLICY horama_draft_check ON %s FOR SELECT TO zak_cloud_owner
         USING (hospital_id = cloud_core.context_hospital()
                AND current_setting(''zakatech.view'', true) = ''horama-draft-check'')', t);
  END LOOP;
END $$;

CREATE FUNCTION cloud_core.horama_encounters_held(ids text[]) RETURNS SETOF text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE h uuid := cloud_core.context_hospital(); l record; found text[] := '{}'; part text[];
BEGIN
  IF h IS NULL OR ids IS NULL OR cardinality(ids) = 0 THEN RETURN; END IF;
  IF cardinality(ids) > 5000 THEN RAISE EXCEPTION 'Too many ids' USING ERRCODE = '22023'; END IF;
  PERFORM set_config('zakatech.view', 'horama-draft-check', true);
  FOR l IN
    SELECT c.conrelid::regclass AS tbl,
           (SELECT a.attname FROM unnest(c.conkey, c.confkey) AS k(src, dst)
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.src
              JOIN pg_attribute r ON r.attrelid = c.confrelid AND r.attnum = k.dst
             WHERE r.attname = 'id') AS enc_col
      FROM pg_constraint c
     WHERE c.contype = 'f' AND c.confrelid = 'cloud_emr.encounters'::regclass AND c.confdeltype <> 'c'
       AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.conrelid AND p.polname = 'horama_draft_check')
       AND (NOT has_table_privilege('zak_horama_api', c.conrelid, 'DELETE')
            OR (c.confdeltype IN ('a','r')
                AND NOT EXISTS (SELECT 1 FROM unnest(c.conkey) k(n)
                                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.n
                                 WHERE a.attname = 'encounterId')))
  LOOP
    EXECUTE format('SELECT coalesce(array_agg(DISTINCT t.%I::text), ''{}'') FROM %s t
                     WHERE t.hospital_id = $1 AND t.%I::text = ANY($2)', l.enc_col, l.tbl, l.enc_col)
      INTO part USING h, ids;
    found := found || part;
  END LOOP;
  PERFORM set_config('zakatech.view', '', true);
  RETURN QUERY SELECT DISTINCT unnest(found);
END $$;

REVOKE ALL ON FUNCTION cloud_core.horama_encounters_held(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud_core.horama_encounters_held(text[]) TO zak_horama_api;

COMMIT;
