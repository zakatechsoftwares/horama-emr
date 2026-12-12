#!/usr/bin/env bash
# 084: restore rehearsal using only the disposable GitHub Actions service container.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${CLOUD_DISPOSABLE_CI:-}" == true ]]
[[ "${CI_POSTGRES_CONTAINER:-}" =~ ^[a-f0-9]{12,64}$ ]]
work="$(mktemp -d)"
cleanup(){ docker exec "$CI_POSTGRES_CONTAINER" dropdb -U ci --if-exists zakatech_cloud_restore_ci >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT
# Never emit the dump to console or upload it.
docker exec "$CI_POSTGRES_CONTAINER" pg_dump -U ci -d zakatech_cloud_ci -Fc --schema=cloud_core --schema=cloud_emr --schema=cloud_clinical > "$work/cloud.dump"
docker exec "$CI_POSTGRES_CONTAINER" createdb -U ci zakatech_cloud_restore_ci
docker exec -i "$CI_POSTGRES_CONTAINER" pg_restore -U ci -d zakatech_cloud_restore_ci --exit-on-error < "$work/cloud.dump"
snapshot="SELECT 'hospitals',count(*) FROM cloud_core.hospitals UNION ALL SELECT 'patients',count(*) FROM cloud_emr.patients UNION ALL SELECT 'visits',count(*) FROM cloud_emr.visits UNION ALL SELECT 'encounters',count(*) FROM cloud_emr.encounters UNION ALL SELECT 'audit',count(*) FROM cloud_emr.audit_logs UNION ALL SELECT 'subscription_invoices',count(*) FROM cloud_core.subscription_invoices UNION ALL SELECT 'subscription_receipts',count(*) FROM cloud_core.subscription_receipts UNION ALL SELECT 'rls_forced',count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('cloud_core','cloud_emr','cloud_clinical') AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity UNION ALL SELECT 'policies',count(*) FROM pg_policies WHERE schemaname IN ('cloud_core','cloud_emr','cloud_clinical') ORDER BY 1;"
for db in zakatech_cloud_ci zakatech_cloud_restore_ci;do docker exec "$CI_POSTGRES_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U ci -d "$db" -Atc "$snapshot" > "$work/$db.txt";done
diff -u "$work/zakatech_cloud_ci.txt" "$work/zakatech_cloud_restore_ci.txt"
docker exec -i "$CI_POSTGRES_CONTAINER" psql -X -v ON_ERROR_STOP=1 -U ci -d zakatech_cloud_restore_ci <<'SQL'
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname IN ('zak_ci_runtime','zak_ci_auth','zak_ci_provision') AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)) THEN RAISE EXCEPTION 'Privileged application login';END IF;
 IF has_schema_privilege('zak_cloud_control','cloud_core','USAGE') OR has_table_privilege('zak_cloud_runtime','cloud_core.staff_login_credentials','SELECT') OR has_table_privilege('zak_cloud_provision','cloud_emr.patients','SELECT') THEN RAISE EXCEPTION 'Restored grant boundary mismatch';END IF;
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.patients WHERE "lastName"='CompiledHttp83') THEN RAISE EXCEPTION 'Compiled HTTP patient missing from restore';END IF;
END $$;
SQL
docker exec -i -e PGPASSWORD=ci-runtime-disposable-only "$CI_POSTGRES_CONTAINER" psql -h 127.0.0.1 -X -v ON_ERROR_STOP=1 -U zak_ci_runtime -d zakatech_cloud_restore_ci <<'SQL'
BEGIN;
SELECT set_config('zakatech.hospital_id','10000000-0000-4000-8000-000000000001',true),set_config('zakatech.identity_id','20000000-0000-4000-8000-000000000081',true),set_config('zakatech.session_id','30000000-0000-4000-8000-000000000081',true);
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id='10000000-0000-4000-8000-000000000001' AND "lastName"='CompiledHttp83') OR EXISTS(SELECT 1 FROM cloud_emr.patients WHERE hospital_id<>'10000000-0000-4000-8000-000000000001') THEN RAISE EXCEPTION 'Restored tenant isolation mismatch';END IF;
END $$;
ROLLBACK;
SQL
echo '[restore-rehearsal] PASS synthetic dump/restore, selected record counts, role privileges and restricted tenant reads'
