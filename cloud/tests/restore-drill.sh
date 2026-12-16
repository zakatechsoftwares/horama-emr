#!/usr/bin/env bash
# Only run inside the disposable Actions postgres service, never on Railway.
set -euo pipefail
[[ "$POSTGRES_DB" == zakatech_cloud_ci && "$POSTGRES_USER" == ci && -z "${PGHOST:-}" ]]
export PGUSER=ci
src=zakatech_cloud_ci
dst=zakatech_restore_ci
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
createdb -T template0 "$dst"
start=$SECONDS
pg_dump -Fc -f "$dir/pilot.dump" "$src"
pg_restore --exit-on-error -d "$dst" "$dir/pilot.dump"
echo "Backup and restore elapsed $((SECONDS-start)) seconds"
for db in "$src" "$dst"; do
 psql -X -qAt -v ON_ERROR_STOP=1 "$db" > "$dir/$db" <<'EOF'
SELECT format('SELECT %L,count(*),md5(coalesce(string_agg(md5(row_to_json(t)::text),'''' ORDER BY md5(row_to_json(t)::text)),'''')) FROM %I.%I t',schemaname||'.'||tablename,schemaname,tablename)
FROM pg_tables WHERE schemaname IN ('cloud_core','cloud_emr') ORDER BY schemaname,tablename
\gexec
SELECT schemaname,tablename,policyname,roles,cmd,qual,with_check FROM pg_policies WHERE schemaname IN ('cloud_core','cloud_emr') ORDER BY 1,2,3;
EOF
done
cmp "$dir/$src" "$dir/$dst"
echo "Verified $(wc -l < "$dir/$src") table and policy entries"
psql -X -v ON_ERROR_STOP=1 "$dst" <<'EOF'
DO $$
BEGIN
 IF (SELECT count(*) FROM pg_tables WHERE schemaname='cloud_emr' AND rowsecurity)<95 THEN RAISE EXCEPTION 'Missing protected tables'; END IF;
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='zak_ci_horama' AND (rolsuper OR rolbypassrls)) THEN RAISE EXCEPTION 'Incorrect application role'; END IF;
END $$;
EOF
cat >"$dir/read.sql" <<'EOF'
\set h random(1, 2)
BEGIN READ ONLY;
SET LOCAL ROLE zak_ci_horama;
SELECT set_config('zakatech.hospital_id','10000000-0000-4000-8000-00000000000'||:h::text,true);
SELECT 1 / CASE WHEN cloud_core.horama_branding()->>'code'=CASE WHEN :h=1 THEN 'fictional-a' ELSE 'fictional-b' END THEN 1 ELSE 0 END;
SELECT count(*) FROM cloud_emr.patients;
SELECT count(*) FROM cloud_emr.users;
COMMIT;
EOF
pgbench -n -c 16 -j 4 -t 100 -f "$dir/read.sql" "$dst" | tee "$dir/result"
grep -q 'transactions actually processed: 1600/1600' "$dir/result"
dropdb "$dst"
