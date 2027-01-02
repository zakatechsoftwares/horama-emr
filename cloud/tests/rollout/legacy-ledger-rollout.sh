#!/usr/bin/env bash
# Review C7 (second recheck): the whole Paystack TEST rollout from the ORIGINAL ledger (name, installed_at only,
# migrations 126-154 installed) to migration 155, on disposable databases only:
#   1. build a staging-like database with migrations up to 125 (bootstrap, fictional data only);
#   2. install 126-154 and write the legacy ledger exactly as the old helper did;
#   3. rehearse: must read the legacy ledger WITHOUT changing the staging database, restore into a uniquely
#      named private copy, install 155 there, pass the checks, record evidence, and drop only its own copy;
#   4. apply: refused without evidence, refused with a stale or mismatched rehearsal, then accepted; adopts
#      checksums for 126-154, installs 155 in one transaction with its ledger row, and changes no data;
#   5. apply again: nothing to do; a changed file is refused.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
export CLOUD_DISPOSABLE_CI=true PGUSER=ci DB_PASS=ci-disposable-only PGPASSWORD=ci-disposable-only PGHOST=127.0.0.1
R="$root/staging-qa/paystack-test-rollout.cjs"
export PAYSTACK_FILES_DIR="$root/cloud/sql"
db=zakatech_cloud_staging
psqlq(){ psql -X -qAtw -v ON_ERROR_STOP=1 -h 127.0.0.1 -U ci "$@"; }

# 1. Bootstrap with the manifest cut at 125 (a temporary copy; cloud/sql and the candidate file are linked in).
boot=$(mktemp -d); cfg=$(mktemp -u)
mkdir -p "$boot/cloud/scripts"
for e in "$root"/* "$root"/.[!.]*; do [ "$(basename "$e")" = cloud ] || ln -s "$e" "$boot/$(basename "$e")"; done
for e in "$root"/cloud/*; do case "$(basename "$e")" in scripts|staging-migrations.json) ;; *) ln -s "$e" "$boot/cloud/$(basename "$e")";; esac; done
for e in "$root"/cloud/scripts/*; do [ "$(basename "$e")" = bootstrap-staging.cjs ] || ln -s "$e" "$boot/cloud/scripts/$(basename "$e")"; done
cp "$root/cloud/scripts/bootstrap-staging.cjs" "$boot/cloud/scripts/"
# Local runs on an older server only (CI uses PostgreSQL 18, like staging).
[ "${LOCAL_PG_MAJOR:-}" = 16 ] && sed -i "s/>=180000/>=160000/" "$boot/cloud/scripts/bootstrap-staging.cjs"
node -e 'const m=require(process.argv[1]);const i=m.findIndex(f=>/\/126_/.test(f));require("fs").writeFileSync(process.argv[2],JSON.stringify(m.slice(0,i),null,1))' \
  "$root/cloud/staging-migrations.json" "$boot/cloud/staging-migrations.json"
CLOUD_STAGING_ADMIN_URL=postgresql://ci:ci-disposable-only@127.0.0.1:5432/$db CLOUD_STAGING_EXPECTED_HOST=127.0.0.1 CLOUD_STAGING_PRIVATE_HOST=127.0.0.1 \
  CLOUD_STAGING_CONFIG_FILE="$cfg" CLOUD_STAGING_CONFIRM=INITIALIZE_EMPTY_CLOUD_STAGING node "$boot/cloud/scripts/bootstrap-staging.cjs" --apply >/dev/null
rm -f "$cfg"

# Two fictional hospitals so the switched-on / switched-off checks have something to check.
psqlq -d $db -c "INSERT INTO cloud_core.hospitals(slug,name,status) VALUES('ci-rollout-a','Fictional Rollout A','ACTIVE'),('ci-rollout-b','Fictional Rollout B','ACTIVE')"

# 2. The state the old helper left: 126-154 installed, ledger with name and installed_at only.
legacy=$(node -e 'const f=require(process.argv[1]).forTests.FILES;console.log(f.filter(n=>!n.startsWith("155_")).join(" "))' "$root/staging-qa/paystack-test-rollout.cjs")
psqlq -d $db -c "CREATE TABLE cloud_core.paystack_rollout(name text PRIMARY KEY,installed_at timestamptz NOT NULL DEFAULT now()); REVOKE ALL ON cloud_core.paystack_rollout FROM PUBLIC;"
for n in $legacy; do
  psqlq -d $db -f "$root/cloud/sql/$n.sql" >/dev/null
  psqlq -d $db -c "INSERT INTO cloud_core.paystack_rollout(name) VALUES('$n')"
done
psqlq -d $db -c "SELECT cloud_core.set_paystack_test('ci-rollout-a',true)" >/dev/null
echo "Legacy state ready: $(psqlq -d $db -c 'SELECT count(*) FROM cloud_core.paystack_rollout') ledger rows, no checksum column"

snapshot(){ pg_dump -h 127.0.0.1 -U ci -d $db --schema-only --no-owner | grep -v -e '^--' -e '^\\restrict' -e '^\\unrestrict' | sha256sum | cut -c1-16; }
data(){ psqlq -d $db -c "SELECT (SELECT count(*) FROM cloud_core.hospitals)||'/'||(SELECT count(*) FROM cloud_core.horama_paystack_test_hospitals WHERE disabled_at IS NULL)||'/'||(SELECT string_agg(name,',' ORDER BY name) FROM cloud_core.paystack_rollout)"; }
expect_fail(){ local what=$1; shift; if out=$("$@" 2>&1); then echo "$out"; echo "FAIL: $what was accepted"; exit 1; else echo "refused as expected ($what): $(echo "$out" | tail -1)"; fi; }

# 3. Rehearse: no change to staging, unique private copy, evidence, cleanup.
schema0=$(snapshot); data0=$(data)
expect_fail "rehearsal without a backup id" env PAYSTACK_ROLLOUT=rehearse node "$R"
out=$(PAYSTACK_ROLLOUT=rehearse PAYSTACK_BACKUP_ID=ci-backup-0001 node "$R")
echo "$out"
rid=$(echo "$out" | sed -n 's/.*PAYSTACK_REHEARSAL_ID=\([0-9a-f-]*\).*/\1/p')
test -n "$rid"
test "$(snapshot)" = "$schema0" || { echo "FAIL: rehearsal changed the staging schema"; exit 1; }
test "$(data)" = "$data0" || { echo "FAIL: rehearsal changed staging data or ledger"; exit 1; }
test "$(psqlq -d $db -c "SELECT count(*) FROM information_schema.columns WHERE table_schema='cloud_core' AND table_name='paystack_rollout' AND column_name='checksum'")" = 0
test "$(psqlq -d postgres -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'zakatech_paystack_drill_%'")" = 0 || { echo "FAIL: private copy left behind"; exit 1; }
echo "PASS rehearsal read the legacy ledger without changing staging and dropped its own copy"

# A copy that this run did not create is never dropped, even with a drill-like name.
psqlq -d postgres -c "CREATE DATABASE zakatech_paystack_drill_not_mine"
PAYSTACK_ROLLOUT=rehearse PAYSTACK_BACKUP_ID=ci-backup-0002 node "$R" >/dev/null
test "$(psqlq -d postgres -c "SELECT count(*) FROM pg_database WHERE datname='zakatech_paystack_drill_not_mine'")" = 1
psqlq -d postgres -c "DROP DATABASE zakatech_paystack_drill_not_mine"
echo "PASS another copy is left alone"

# 4. Apply: needs matching, fresh evidence.
expect_fail "apply without evidence" env PAYSTACK_ROLLOUT=apply node "$R"
expect_fail "apply with another backup" env PAYSTACK_ROLLOUT=apply PAYSTACK_BACKUP_ID=ci-backup-9999 PAYSTACK_REHEARSAL_ID=$rid node "$R"
psqlq -d postgres -c "UPDATE public.zak_paystack_rehearsals SET passed_at=now()-interval '25 hours' WHERE id='$rid'"
expect_fail "apply with a stale rehearsal" env PAYSTACK_ROLLOUT=apply PAYSTACK_BACKUP_ID=ci-backup-0001 PAYSTACK_REHEARSAL_ID=$rid node "$R"
psqlq -d postgres -c "UPDATE public.zak_paystack_rehearsals SET passed_at=now() WHERE id='$rid'"
PAYSTACK_ROLLOUT=apply PAYSTACK_BACKUP_ID=ci-backup-0001 PAYSTACK_REHEARSAL_ID=$rid node "$R"
test "$(psqlq -d $db -c "SELECT count(*) FROM cloud_core.paystack_rollout WHERE name LIKE '155_%' AND checksum IS NOT NULL AND NOT checksum_adopted")" = 1
test "$(psqlq -d $db -c "SELECT count(*) FROM cloud_core.paystack_rollout WHERE checksum_adopted")" = "$(echo $legacy | wc -w)"
test "$(psqlq -d $db -c "SELECT to_regclass('cloud_core.horama_paystack_test_patients') IS NOT NULL")" = t
test "$(psqlq -d $db -c "SELECT count(*) FROM cloud_core.horama_paystack_test_hospitals WHERE disabled_at IS NULL")" = 1
echo "PASS apply adopted legacy checksums, installed 155 with its ledger row, kept the switched-on hospital"

# After apply, the staging ledger differs from the rehearsal, so the same evidence cannot be reused.
expect_fail "reusing evidence after staging changed" env PAYSTACK_ROLLOUT=apply PAYSTACK_BACKUP_ID=ci-backup-0001 PAYSTACK_REHEARSAL_ID=$rid node "$R"

# 5. A changed file is refused on the next rehearsal (and nothing is installed).
changed=$(mktemp -d); cp "$root"/cloud/sql/*.sql "$changed"/; echo "-- edited" >> "$changed/154_merchant_email_codes.sql"
expect_fail "a changed installed file" env PAYSTACK_ROLLOUT=rehearse PAYSTACK_BACKUP_ID=ci-backup-0003 PAYSTACK_FILES_DIR="$changed" node "$R"
test "$(psqlq -d postgres -c "SELECT count(*) FROM pg_database WHERE datname LIKE 'zakatech_paystack_drill_%'")" = 0
echo "PASS changed files are refused and the copy is still cleaned up"

# An interrupted migration leaves neither its change nor its ledger row (the file and the row share one transaction).
psqlq -d postgres -c "CREATE DATABASE zakatech_ci_atomic"
psqlq -d zakatech_ci_atomic -c "CREATE SCHEMA cloud_core; CREATE TABLE cloud_core.paystack_rollout(name text PRIMARY KEY,installed_at timestamptz NOT NULL DEFAULT now(),checksum text,checksum_adopted boolean NOT NULL DEFAULT false)"
broken=$(mktemp -d); printf -- '-- fictional\nBEGIN;\nCREATE TABLE cloud_core.zz_ci_half(x int);\nSELECT 1/0;\nCOMMIT;\n' > "$broken/155_horama_paystack_test_patients.sql"
PAYSTACK_FILES_DIR="$broken" node -e 'const t=require(process.argv[1]).forTests;process.stdout.write(t.sql("155_horama_paystack_test_patients","zakatech_ci_atomic","abc"))' "$R" > "$broken/wrapped.sql"
grep -q "pg_advisory_xact_lock" "$broken/wrapped.sql"
if psqlq -d zakatech_ci_atomic -f "$broken/wrapped.sql" >/dev/null 2>&1; then echo "FAIL: broken file applied"; exit 1; fi
test "$(psqlq -d zakatech_ci_atomic -c "SELECT count(*) FROM cloud_core.paystack_rollout")" = 0
test "$(psqlq -d zakatech_ci_atomic -c "SELECT to_regclass('cloud_core.zz_ci_half') IS NULL")" = t
psqlq -d postgres -c "DROP DATABASE zakatech_ci_atomic"
echo "PASS a migration that fails half-way leaves neither its change nor its ledger row"
echo "All legacy-ledger rollout checks passed"
