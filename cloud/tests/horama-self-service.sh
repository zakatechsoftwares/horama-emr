#!/usr/bin/env bash
# Self-service sign-up, payments, trial guards and operator responsibility (staging migrations 121, 122, 125, 128, 132).
# Disposable CI PostgreSQL only: run as the last isolation step, after every other test has used the database.
set -euo pipefail
[[ "${CLOUD_DISPOSABLE_CI:-}" == true ]]
export PGHOST=127.0.0.1 PGDATABASE=zakatech_cloud_ci
ci(){ PGPASSWORD=ci-disposable-only psql -X -qAt -v ON_ERROR_STOP=1 -U ci "$@"; }
ops(){ PGPASSWORD=ci-ops-disposable-only psql -X -qAt -v ON_ERROR_STOP=1 -U zak_ops_provision -c "$1" 2>&1; }
api(){ PGPASSWORD=ci-horama-disposable-only PGOPTIONS="-c zakatech.hospital_id=$1" psql -X -qAt -v ON_ERROR_STOP=1 -U zak_ci_horama -c "$2" 2>&1; }
fail(){ echo "FAIL: $*"; exit 1; }
has(){ [[ "$1" == *"$2"* ]] || fail "$3 — got: $1"; }
lacks(){ [[ "$1" != *"$2"* ]] || fail "$3 — got: $1"; }

# Prerequisites that staging already has.
[[ "$(ci -c "SELECT count(*) FROM pg_roles WHERE rolname='zak_ops_provision'")" == 0 ]] && \
 ci -c "CREATE ROLE zak_ops_provision LOGIN NOSUPERUSER NOBYPASSRLS IN ROLE zak_cloud_provision PASSWORD 'ci-ops-disposable-only'"
[[ "$(ci -c "SELECT to_regclass('cloud_core.facility_applications') IS NULL")" == t ]] && ci -f cloud/staging/085_applications_and_renewals.sql
O=7c1e0000-0000-4000-8000-0000000000a1 X=7c1e0000-0000-4000-8000-0000000000a2
ci -c "INSERT INTO cloud_core.platform_operators(id,email,billing_enabled,overview_enabled) VALUES('$O','ci-steward@example.invalid',true,true)" >/dev/null
ci -c "INSERT INTO cloud_core.platform_operator_sessions(id,operator_id,expires_at) VALUES('$X','$O',now()+interval '1 hour')" >/dev/null
if [[ "$(ci -c "SELECT count(*) FROM cloud_core.plans WHERE code='DEMO_MONTHLY_V1'")" == 0 ]]; then
 ci -c "INSERT INTO cloud_core.plans(code,name,monthly_minor_units) VALUES('DEMO_MONTHLY_V1','Demo',120000)" >/dev/null
 ci -c "INSERT INTO cloud_core.platform_plan_versions(code,family,revision,monthly_kobo,operator_id,session_id,reference) VALUES('DEMO_MONTHLY_V1','DEMO_MONTHLY',1,120000,'$O','$X','ci')" >/dev/null
fi
for m in staging-qa/121_horama_self_service.sql staging-qa/122_horama_trial_guards.sql staging-qa/125_horama_stewardship.sql; do ci -f "$m"; done
OX="'$O'::uuid,'$X'::uuid"
signup(){ ops "SELECT cloud_core.horama_signup('$1','$2','$3','DEMO_MONTHLY_V1','Ada','Okafor',${4:-false})"; }
hid(){ ci -c "SELECT id FROM cloud_core.hospitals WHERE slug='$1'"; }
pay(){ # token amount -> settle result (fake Monnify transaction)
 local r; r=$(ops "SELECT cloud_core.horama_pay_prepare('$1')->>'reference'")
 ops "SELECT cloud_core.horama_pay_confirm('$1','$r','MNFY|CI|$r','https://sandbox.sdk.monnify.com/checkout/ci')" >/dev/null
 ops "SELECT cloud_core.horama_pay_settle('$r','MNFY|CI|$r',$2)"; }

# Sign-up: instant onboarding with a trial; repeat and lookalike sign-ups.
has "$(signup 'CI Okafor Clinic' ci-okafor ci.okafor.clinic@gmail.com)" '"slug": "ci-okafor"' 'automatic sign-up'
has "$(signup 'Other Hospital' ci-okafor someone@gmail.com)" 'already in use' 'hospital code reuse refused'
has "$(signup 'Another One' ci-another ci.okafor.clinic@gmail.com)" 'already in use' 'email reuse refused'
has "$(signup 'The CI Okafor Specialist Hospital' ci-okafor-2 bola@yahoo.com)" '"lookalike": true' 'same name held'
has "$(signup 'Bright Star' ci-bright ci.okafor.clinic@yahoo.com)" '"lookalike": true' 'same mailbox name held'
has "$(signup 'The CI Okafor Specialist Hospital' ci-okafor-2 bola@yahoo.com true)" '"review": true' 'different hospital goes to review'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.hospitals WHERE slug IN ('ci-okafor-2','ci-bright')")" == 0 ]] || fail 'held sign-ups must not create hospitals'
H=$(hid ci-okafor)
has "$(api "$H" "SELECT cloud_core.horama_access(false)")" '"setupFeeDue": true' 'trial with setup fee due'

# Setup fee, then monthly payment: immediate activation; wrong amounts refused; settling twice harmless.
T=$(api "$H" "SELECT cloud_core.horama_pay_link()->>'token'")
has "$(api "$H" "SELECT cloud_core.horama_pay_link()->>'kind'")" SETUP 'setup fee owed first'
R=$(ops "SELECT cloud_core.horama_pay_prepare('$T')->>'reference'")
ops "SELECT cloud_core.horama_pay_confirm('$T','$R','MNFY|CI|bad','https://sandbox.sdk.monnify.com/checkout/ci')" >/dev/null
has "$(ops "SELECT cloud_core.horama_pay_settle('$R','MNFY|CI|bad',49999999)")" 'Exact payment' 'short payment refused'
has "$(ops "SELECT cloud_core.horama_pay_settle('$R','MNFY|CI|bad',50000000)")" '"settled": true' 'setup fee settled'
has "$(ops "SELECT cloud_core.horama_pay_settle('$R','MNFY|CI|bad',50000000)")" '"alreadyPaid": true' 'repeat settlement harmless'
has "$(api "$H" "SELECT cloud_core.horama_access(false)")" '"status": "SETUP_PAID"' 'setup paid'
T2=$(api "$H" "SELECT cloud_core.horama_pay_link()->>'token'")
has "$(api "$H" "SELECT cloud_core.horama_pay_link()->>'kind'")" MONTHLY 'first monthly invoice owed'
has "$(pay "$T2" 120000)" '"settled": true' 'monthly settled'
has "$(api "$H" "SELECT cloud_core.horama_access(false)")" '"status": "ACTIVE"' 'subscription active at once'
[[ -z "$(api "$H" "SELECT cloud_core.horama_pay_link()")" ]] || fail 'nothing owed after paying'
has "$(api "$H" "SELECT cloud_core.horama_pay_settle('x','y',1)")" 'permission denied' 'hospital login cannot settle payments'
has "$(api "$H" "SELECT cloud_core.horama_change_owner($OX,'ci-okafor','x@y.ng','reason')")" 'permission denied' 'hospital login cannot change owner'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.platform_operator_sessions WHERE operator_id=cloud_core.horama_automation() AND revoked_at IS NULL")" == 0 ]] || fail 'automation sessions left open'

# Operator review of a held sign-up, owner email change, and taking responsibility.
A=$(ci -c "SELECT id FROM cloud_core.facility_applications WHERE slug='ci-okafor-2' AND decision='PENDING'")
has "$(ops "SELECT cloud_core.ops_queue($OX)->'requests'")" 'Looks like ci-okafor' 'review list shows the reason'
has "$(ops "SELECT cloud_core.review_facility($OX,'$A',true,'Checked by phone','x')")" '"selfService": true' 'held sign-up approved'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_self_service s JOIN cloud_core.hospitals h ON h.id=s.hospital_id WHERE h.slug='ci-okafor-2' AND h.status='ACTIVE' AND s.owner_identity IS NOT NULL")" == 1 ]] || fail 'approved sign-up onboarded'
has "$(ops "SELECT cloud_core.horama_change_owner($OX,'ci-okafor','owner@ci-okafor.ng','Verified by phone')")" '"newEmail": "owner@ci-okafor.ng"' 'owner email changed'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.identities i JOIN cloud_core.staff_links k ON k.identity_id=i.id JOIN cloud_emr.users u ON u.hospital_id=k.hospital_id AND u.id=k.staff_id WHERE i.email='owner@ci-okafor.ng' AND u.email='owner@ci-okafor.ng'")" == 1 ]] || fail 'owner email changed in both records'
has "$(ops "SELECT cloud_core.horama_change_owner($OX,'ci-okafor','bola@yahoo.com','Verified')")" 'already in use' 'owner email must be unused'
has "$(ops "SELECT cloud_core.horama_claim_hospital($OX,'ci-okafor','Owner called; I will look after it')")" '"slug": "ci-okafor"' 'operator takes responsibility'
has "$(ops "SELECT cloud_core.horama_claim_hospital($OX,'ci-okafor','again')")" 'already has a responsible operator' 'only once'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.hospital_onboarding o JOIN cloud_core.hospitals h ON h.id=o.hospital_id WHERE h.slug='ci-okafor' AND o.operator_id='$O'")" == 1 ]] || fail 'responsibility recorded'
echo "PASS self-service sign-up, payments, trial guards and operator responsibility"

# Migration 128: sign-in throttle and sign-up verification kept in PostgreSQL (survive restarts, shared by replicas).
ci -f staging-qa/128_durable_limits.sql
sha(){ printf '%s' "$1" | sha256sum | cut -c1-64; }
A=$(sha ci-doc-001) B=$(sha ci-nrs-001)
for i in 1 2 3 4; do api "$H" "SELECT cloud_core.horama_login_failed('$A')" >/dev/null; done
[[ "$(api "$H" "SELECT cloud_core.horama_login_wait('$A')")" == 0 ]] || fail '4 wrong passwords still allowed'
api "$H" "SELECT cloud_core.horama_login_failed('$A')" >/dev/null
[[ "$(api "$H" "SELECT cloud_core.horama_login_wait('$A')")" -gt 890 ]] || fail '5th wrong password pauses the account'
[[ "$(api "$H" "SELECT cloud_core.horama_login_wait('$B')")" == 0 ]] || fail 'other accounts unaffected'
api "$H" "SELECT cloud_core.horama_login_ok('$A')" >/dev/null
[[ "$(api "$H" "SELECT cloud_core.horama_login_wait('$A')")" -gt 890 ]] || fail 'a correct password cannot lift a pause'
has "$(api "$H" "SELECT count(*) FROM cloud_core.login_throttle")" 'permission denied' 'hospital login cannot read throttle rows'
has "$(api "$H" "SELECT cloud_core.signup_allow('mail',1,60)")" 'permission denied' 'hospital login cannot use sign-up limits'
has "$(ops "SELECT cloud_core.horama_login_wait('$A')")" 'permission denied' 'operator cannot touch sign-in throttle'
[[ "$(ops "SELECT cloud_core.signup_allow('cooldown:$B',1,60)")" == t ]] || fail 'first request allowed'
[[ "$(ops "SELECT cloud_core.signup_allow('cooldown:$B',1,60)")" == f ]] || fail 'limit enforced'
has "$(ops "SELECT cloud_core.signup_allow('anything',1,60)")" 'invalid limit' 'only known buckets'
K=$(openssl rand -hex 24) RIGHT=$(sha "$K:12345678") WRONG=$(sha "$K:00000000")
ops "SELECT cloud_core.signup_challenge_put('$K','CODE','{\"slug\":\"ci-x\"}','$RIGHT',600)" >/dev/null
has "$(ops "SELECT cloud_core.signup_challenge_take('$K','CODE','$WRONG')")" incorrect 'wrong code counted'
has "$(ops "SELECT cloud_core.signup_challenge_take('$K','REVIEW',null)")" invalid 'kind must match'
has "$(ops "SELECT cloud_core.signup_challenge_take('$K','CODE','$RIGHT')")" '"slug": "ci-x"' 'right code returns details'
has "$(ops "SELECT cloud_core.signup_challenge_take('$K','CODE','$RIGHT')")" invalid 'code is single use'
has "$(ops "SELECT count(*) FROM cloud_core.signup_challenges")" 'permission denied' 'operator cannot read challenges directly'
[[ "$(ci -c "SELECT bool_and(relrowsecurity AND relforcerowsecurity) FROM pg_class WHERE oid IN ('cloud_core.login_throttle'::regclass,'cloud_core.signup_limits'::regclass,'cloud_core.signup_challenges'::regclass)")" == t ]] || fail 'RLS forced on new tables'
echo "PASS: durable sign-in throttle and sign-up verification (migration 128)"

# Migration 132: Basic, Standard and Premium plans, per-plan setup fees, module tiers.
ci -f staging-qa/132_horama_plans.sql
plan(){ ops "SELECT cloud_core.horama_signup('$1','$2','$3','$4','Ada','Okafor',false)"; }
has "$(plan 'CI Demo Plan Clinic' ci-demo-plan ci.demo@example.org DEMO_MONTHLY_V1)" 'Invalid sign-up' 'old test plans no longer offered at sign-up'
has "$(plan 'CI Basic Clinic' ci-basic ci.basic@example.org BASIC_V1)" '"slug": "ci-basic"' 'Basic sign-up'
HB=$(hid ci-basic)
has "$(api "$HB" "SELECT cloud_core.horama_plan_tier()")" '"tier": 1' 'Basic is tier 1'
has "$(api "$H" "SELECT cloud_core.horama_plan_tier()")" '"tier": 3' 'earlier test plan keeps every module'
SB=$(ci -c "SELECT staff_id FROM cloud_core.staff_links k JOIN cloud_core.hospitals h ON h.id=k.hospital_id WHERE h.slug='ci-basic' LIMIT 1")
OPTS=$(api "$HB" "SELECT jsonb_agg(e->>'code' ORDER BY e->>'code') FROM jsonb_array_elements(cloud_core.horama_plan('$SB')->'plans') e")
[[ "$OPTS" == '["BASIC_V1", "PREMIUM_V1", "STANDARD_V1"]' ]] || fail "in-app choice offers only the three plans — got $OPTS"
has "$(api "$HB" "SELECT cloud_core.horama_plan('$SB','DEMO_PLUS_V1')")" 'Unavailable plan' 'cheap test plan cannot be chosen'
has "$(api "$HB" "SELECT cloud_core.horama_plan('$SB','STANDARD_V1')->>'selection'")" STANDARD_V1 'upgrade chosen during trial'
has "$(api "$HB" "SELECT cloud_core.horama_plan_tier()")" '"tier": 2' 'trial follows the chosen plan'
[[ "$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'amountKobo'")" == 40000000 ]] || fail 'setup fee follows the chosen plan (Standard ₦400,000)'
has "$(plan 'Zenith Premium Hospital' ci-premium admin@zenith-premium-ci.org PREMIUM_V1)" '"slug": "ci-premium"' 'Premium sign-up'
HP=$(hid ci-premium)
[[ "$(api "$HP" "SELECT cloud_core.horama_pay_link()->>'amountKobo'")" == 50000000 ]] || fail 'Premium setup fee ₦500,000'
has "$(api "$HP" "SELECT count(*) FROM cloud_core.horama_plan_terms")" 'permission denied' 'hospital login cannot read plan terms'
[[ "$(ci -c "SELECT string_agg(code||'='||monthly_kobo,',' ORDER BY code) FROM cloud_core.platform_plan_versions WHERE family IN ('BASIC','STANDARD','PREMIUM')")" == 'BASIC_V1=10000000,PREMIUM_V1=20000000,STANDARD_V1=15000000' ]] || fail 'monthly prices'
echo "PASS: Basic, Standard and Premium plans with per-plan setup fees and tiers (migration 132)"

# Post-grace reactivation. Synthetic fixtures and fake provider references only.
# The native administrative export projection is present on staging, but this disposable
# final-step fixture may lack 124. Install the existing reviewed dependency, not wider grants.
if [[ "$(ci -c "SELECT to_regprocedure('cloud_core.horama_administration(text,text,text,text,boolean)') IS NULL")" == t ]]; then
 ci -f cloud/sql/124_horama_administration.sql
fi
ci -f staging-qa/20261225_horama_reactivation.sql
# Existing paid hospital missed three months and the renewal scheduler never ran.
# Shift the existing paid invoice and subscription together (disposable CI only).
ci -c "UPDATE cloud_core.subscription_invoices SET period_start=now()-interval '4 months',period_end=now()-interval '3 months' WHERE hospital_id='$H' AND id IN (SELECT invoice_id FROM cloud_core.subscription_receipts WHERE hospital_id='$H'); UPDATE cloud_core.subscriptions SET period_start=now()-interval '4 months',period_end=now()-interval '3 months' WHERE hospital_id='$H'" >/dev/null
has "$(api "$H" "SELECT cloud_core.horama_access(false)")" '"status": "PAST_DUE"' 'lapsed paid hospital'
# Concurrent link retrieval produces one quote, one token and no payment receipt.
tmp=$(mktemp -d)
api "$H" "SELECT cloud_core.horama_pay_link()->>'token'" >"$tmp/first" & P1=$!
api "$H" "SELECT cloud_core.horama_pay_link()->>'token'" >"$tmp/second" & P2=$!
wait "$P1"; wait "$P2"
RT=$(cat "$tmp/first"); [[ -n "$RT" && "$RT" == "$(cat "$tmp/second")" ]] || fail 'concurrent quotes must return same token'
rm -rf "$tmp"
Q=$(ci -c "SELECT invoice_id FROM cloud_core.horama_charges WHERE token='$RT'")
[[ "$(ci -c "SELECT count(*) FROM cloud_core.subscription_invoices i WHERE hospital_id='$H' AND superseded_by IS NULL AND NOT EXISTS(SELECT 1 FROM cloud_core.subscription_receipts r WHERE r.invoice_id=i.id)")" == 1 ]] || fail 'one outstanding quote'
[[ "$(api "$H" "SELECT cloud_core.horama_pay_link()->>'reactivation'")" == true ]] || fail 'reactivation flagged'
[[ "$(api "$H" "SELECT cloud_core.horama_pay_link()->>'periodStart'")" == "" ]] || fail 'no promised historical period'
[[ "$(api "$H" "SELECT cloud_core.horama_pay_link()->>'amountKobo'")" == 120000 ]] || fail 'one month only'
[[ "$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'token'")" != "$RT" ]] || fail 'another tenant never sees reactivation token'
has "$(api "$H" "SELECT cloud_core.horama_monthly_quote('$HB')")" 'permission denied' 'quote helper private'
has "$(api "$H" "SELECT count(*) FROM cloud_core.horama_payment_reviews")" 'permission denied' 'review table private'
has "$(ops "SELECT cloud_core.horama_pay_view('$RT')")" '"reactivation": true' 'checkout uses fresh-month language'
BILLED=$(ops "SELECT cloud_core.platform_subscription_metrics($OX)->>'invoicedKobo'")
COLLECTED=$(ops "SELECT cloud_core.platform_subscription_metrics($OX)->>'attestedReceiptsKobo'")
RECEIPTS=$(ci -c "SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id='$H'")
R1=$(ops "SELECT cloud_core.horama_pay_prepare('$RT')->>'reference'")
has "$(ops "SELECT cloud_core.horama_pay_prepare('$RT')")" 'initialization in progress' 'concurrent initialization refused'
ops "SELECT cloud_core.horama_pay_confirm('$RT','$R1','MNFY|CI|$R1','https://sandbox.sdk.monnify.com/checkout/ci')" >/dev/null
[[ "$(ops "SELECT cloud_core.horama_pay_prepare('$RT')->>'reference'")" == "$R1" ]] || fail 'initialized checkout reused'
# A stale initialized checkout is followed by a retry; verify both later.
ci -c "UPDATE cloud_core.horama_charge_attempts SET initialized_at=now()-interval '41 minutes',created_at=now()-interval '42 minutes' WHERE reference='$R1'" >/dev/null
R2=$(ops "SELECT cloud_core.horama_pay_prepare('$RT')->>'reference'")
[[ "$R1" != "$R2" ]] || fail 'retry after old checkout'
ops "SELECT cloud_core.horama_pay_confirm('$RT','$R2','MNFY|CI|$R2','https://sandbox.sdk.monnify.com/checkout/ci')" >/dev/null
has "$(ops "SELECT cloud_core.horama_pay_settle('$R1','MNFY|CI|$R1',119999)")" 'Exact payment' 'wrong amount cannot reactivate'
[[ "$(api "$H" "SELECT cloud_core.horama_access(false)->>'status'")" == PAST_DUE ]] || fail 'pending payment never activates'
tmp=$(mktemp -d)
ops "SELECT cloud_core.horama_pay_settle('$R1','MNFY|CI|$R1',120000)" >"$tmp/first" & P1=$!
ops "SELECT cloud_core.horama_pay_settle('$R1','MNFY|CI|$R1',120000)" >"$tmp/second" & P2=$!
wait "$P1"; wait "$P2"
BOTH=$(cat "$tmp/first" "$tmp/second"); rm -rf "$tmp"
has "$BOTH" '"reactivation": true' 'one concurrent verification restarts'
has "$BOTH" '"alreadyPaid": true' 'other concurrent verification replays'
NEW=$(ci -c "SELECT superseded_by FROM cloud_core.subscription_invoices WHERE id='$Q'")
[[ -n "$NEW" && "$Q" != "$NEW" ]] || fail 'original invoice retained and linked to replacement'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.subscription_receipts WHERE invoice_id='$Q'")" == 0 ]] || fail 'expired invoice never receipted'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.subscription_receipts WHERE invoice_id='$NEW' AND amount_kobo=120000")" == 1 ]] || fail 'one exact receipt'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.subscription_receipts WHERE hospital_id='$H'")" == "$((RECEIPTS+1))" ]] || fail 'no duplicate receipt'
[[ "$(ci -c "SELECT s.period_start=i.period_start AND s.period_end=i.period_end AND s.period_start BETWEEN now()-interval '2 minutes' AND now() AND s.period_end=((s.period_start AT TIME ZONE 'Africa/Lagos')+interval '1 month') AT TIME ZONE 'Africa/Lagos' FROM cloud_core.subscriptions s JOIN cloud_core.subscription_invoices i ON i.id='$NEW' WHERE s.hospital_id='$H'")" == t ]] || fail 'new exact verified month in Lagos'
[[ "$(api "$H" "SELECT cloud_core.horama_access(false)->>'status'")" == ACTIVE ]] || fail 'verified reactivation restores access'
has "$(ops "SELECT cloud_core.horama_pay_settle('$R1','MNFY|CI|$R1',120000)")" '"alreadyPaid": true' 'same payment replay harmless'
has "$(ops "SELECT cloud_core.horama_pay_pending('$RT',NULL)")" "$R2" 'different initialized attempt remains discoverable'
has "$(ops "SELECT cloud_core.horama_pay_settle('$R2','MNFY|CI|$R2',120000)")" '"reviewRequired": true' 'different payment requires review'
has "$(ops "SELECT cloud_core.horama_pay_settle('$R2','MNFY|CI|$R2',120000)")" '"reviewRequired": true' 'review replay harmless'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_payment_reviews WHERE reference='$R2' AND reason='DUPLICATE_PAYMENT'")" == 1 ]] || fail 'duplicate payment audited once'
[[ "$(ops "SELECT cloud_core.platform_subscription_metrics($OX)->>'invoicedKobo'")" == "$BILLED" ]] || fail 'historical superseded amount not double billed'
[[ "$(ops "SELECT cloud_core.platform_subscription_metrics($OX)->>'attestedReceiptsKobo'")" == "$((COLLECTED+120000))" ]] || fail 'only paid replacement recognised'
[[ "$(ops "SELECT cloud_core.read_subscription_status($OX,'$H')->>'unpaidKobo'")" == 0 ]] || fail 'superseded invoice not an arrear'
SH=$(ci -c "SELECT staff_id FROM cloud_core.staff_links WHERE hospital_id='$H' LIMIT 1")
[[ "$(api "$H" "SELECT cloud_core.horama_plan('$SH')->>'outstanding'")" == false ]] || fail 'superseded not open in plan settings'
has "$(api "$H" "SELECT cloud_core.horama_administration('$SH','EXPORT',NULL,NULL,false)->'invoices'")" "$NEW" 'export links replacement'
has "$(ops "SELECT cloud_core.attest_subscription_receipt($OX,'$H','$Q',120000,'CI-OLD','old invoice',gen_random_uuid())")" 'stale invoice requires review' 'manual receipt cannot settle superseded invoice'

has "$(ops "SELECT cloud_core.ops_queue($OX)->'paymentReviews'")" 'DUPLICATE_PAYMENT' 'owner reconciliation queue'
lacks "$(ops "SELECT cloud_core.ops_queue($OX)->'invoices'")" "$Q" 'superseded quote excluded from open invoices'
[[ -z "$(api "$H" "SELECT cloud_core.horama_pay_link()")" ]] || fail 'no charge while restarted subscription active'
# First monthly invoice after one-time setup, exact grace boundary exceeded.
SET=$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'token'")
has "$(pay "$SET" 40000000)" '"settled": true' 'setup payment once'
ci -c "UPDATE cloud_core.subscription_invoices SET period_start=now()-interval '167 hours',period_end=now()+interval '23 days' WHERE hospital_id='$HB'" >/dev/null
FIRST=$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'token'")
[[ "$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'reactivation'")" == false ]] || fail 'checkout initiated within grace'
FR=$(ops "SELECT cloud_core.horama_pay_prepare('$FIRST')->>'reference'")
ops "SELECT cloud_core.horama_pay_confirm('$FIRST','$FR','MNFY|CI|$FR','https://sandbox.sdk.monnify.com/checkout/ci')" >/dev/null
# Simulate crossing cutoff while provider checkout remains open.
ci -c "UPDATE cloud_core.subscription_invoices SET period_start=now()-interval '168 hours' WHERE hospital_id='$HB'" >/dev/null
[[ "$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'reactivation'")" == true ]] || fail 'at exact grace cutoff restart first month'
[[ "$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'token'")" == "$FIRST" ]] || fail 'same quote across cutoff'
[[ "$(api "$HB" "SELECT cloud_core.horama_pay_link()->>'amountKobo'")" == 15000000 ]] || fail 'first reactivation monthly price not setup fee'
has "$(ops "SELECT cloud_core.horama_pay_settle('$FR','MNFY|CI|$FR',15000000)")" '"reactivation": true' 'checkout verified after cutoff starts fresh first month'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_charges WHERE hospital_id='$HB' AND kind='SETUP' AND paid_at IS NOT NULL")" == 1 ]] || fail 'setup fee not charged twice'
# Within grace: contiguous period preserved. Use the same paid fictional hospital with adjusted test clock rows.
ci -c "UPDATE cloud_core.subscription_invoices SET period_start=now()-interval '1 month 1 day',period_end=now()-interval '1 day' WHERE id='$NEW'; UPDATE cloud_core.subscriptions SET period_start=now()-interval '1 month 1 day',period_end=now()-interval '1 day' WHERE hospital_id='$H'" >/dev/null
has "$(api "$H" "SELECT cloud_core.horama_access(false)")" '"status": "GRACE"' 'in read-only grace'
ops "SELECT cloud_core.schedule_renewals()" >/dev/null
DUE=$(ci -c "SELECT period_end FROM cloud_core.subscriptions WHERE hospital_id='$H'")
GT=$(api "$H" "SELECT cloud_core.horama_pay_link()->>'token'")
[[ "$(api "$H" "SELECT cloud_core.horama_pay_link()->>'reactivation'")" == false ]] || fail 'grace is not a fresh month'
has "$(pay "$GT" 120000)" '"reactivation": false' 'renewal within grace'
[[ "$(ci -c "SELECT period_start FROM cloud_core.subscriptions WHERE hospital_id='$H'")" == "$DUE" ]] || fail 'contiguous grace renewal starts at original due'
# Provider initiated before owner suspension: verified payment is held, not applied.
ST=$(api "$HP" "SELECT cloud_core.horama_pay_link()->>'token'")
SR=$(ops "SELECT cloud_core.horama_pay_prepare('$ST')->>'reference'")
ops "SELECT cloud_core.horama_pay_confirm('$ST','$SR','MNFY|CI|$SR','https://sandbox.sdk.monnify.com/checkout/ci')" >/dev/null
ci -c "UPDATE cloud_core.hospitals SET status='SUSPENDED' WHERE id='$HP'" >/dev/null
[[ -z "$(api "$HP" "SELECT cloud_core.horama_pay_link()")" ]] || fail 'suspended cannot initiate a payment'
has "$(ops "SELECT cloud_core.horama_pay_settle('$SR','MNFY|CI|$SR',50000000)")" '"reviewRequired": true' 'verified payment on suspended hospital held'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_charges WHERE hospital_id='$HP' AND paid_at IS NOT NULL")" == 0 ]] || fail 'suspension not bypassed'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_payment_reviews WHERE reference='$SR' AND reason='HOSPITAL_INACTIVE'")" == 1 ]] || fail 'reason recorded'
[[ "$(ci -c "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='cloud_core.horama_payment_reviews'::regclass")" == t ]] || fail 'review RLS forced'
echo "PASS: post-grace fresh-month reactivation, exact payment, immutable history, duplicate review, grace renewal and suspension"

# Owner controls, separate from bills: last, disposable only.
ci -f staging-qa/20261225_horama_owner_controls.sql
ACT1=$(ci -c "SELECT gen_random_uuid()")
ACT2=$(ci -c "SELECT gen_random_uuid()")
ACT3=$(ci -c "SELECT gen_random_uuid()")
ACT4=$(ci -c "SELECT gen_random_uuid()")
OTHER=7c1e0000-0000-4000-8000-0000000000b1 OTHER_SESSION=7c1e0000-0000-4000-8000-0000000000b2
ci -c "INSERT INTO cloud_core.platform_operators(id,email,billing_enabled,overview_enabled) VALUES('$OTHER','ci-readonly-operator@example.invalid',false,true); INSERT INTO cloud_core.platform_operator_sessions(id,operator_id,expires_at) VALUES('$OTHER_SESSION','$OTHER',now()+interval '1 hour')" >/dev/null
# A claimed hospital is managed by the responsible billing+overview operator only.
has "$(ops "SELECT cloud_core.horama_manage_facility('$OTHER','$OTHER_SESSION','$H','$ACT1',NULL,'SUSPEND',NULL,'CI test')")" 'Billing operator' 'overview-only operator cannot suspend'
has "$(ops "SELECT cloud_core.horama_manage_facility($OX,'$HB','$ACT1',NULL,'EXTEND',3,'CI test')")" 'not managed' 'unclaimed hospital not managed'
has "$(api "$H" "SELECT cloud_core.horama_manage_facility($OX,'$H','$ACT1',NULL,'SUSPEND',NULL,'CI test')")" 'permission denied' 'tenant cannot suspend'
has "$(api "$H" "SELECT * FROM cloud_core.horama_facility_actions")" 'permission denied' 'tenant cannot read audit'
has "$(ops "SELECT * FROM cloud_core.horama_facility_actions")" 'permission denied' 'provisioning login cannot directly read audit'
snapshot(){ ci -c "SELECT md5(coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY hospital_id)::text FROM cloud_core.subscriptions s WHERE hospital_id='$H'),'')||coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY id)::text FROM cloud_core.subscription_invoices i WHERE hospital_id='$H'),'')||coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY id)::text FROM cloud_core.subscription_receipts r WHERE hospital_id='$H'),''))"; }
OLD_LEDGER=$(snapshot)
manage(){ ops "SELECT cloud_core.horama_manage_facility($OX,'$H','$1',$2,'$3',$4,'$5')"; }
has "$(manage "$ACT1" NULL EXTEND 31 'Too long')" 'Valid action' 'extension cap enforced'
has "$(manage "$ACT1" NULL EXTEND 3 'Verified complimentary grant')" '"operation": "EXTEND"' 'extension recorded'
UNTIL=$(api "$H" "SELECT cloud_core.horama_access(false)->>'complimentaryUntil'")
[[ -n "$UNTIL" ]] || fail 'courtesy field available to own tenant'
[[ "$(ci -c "SELECT ('$UNTIL'::timestamptz=period_end+interval '72 hours') FROM cloud_core.subscriptions WHERE hospital_id='$H'")" == t ]] || fail 'grant adds days after paid end'
[[ -z "$(api "$HB" "SELECT cloud_core.horama_access(false)->>'complimentaryUntil'")" ]] || fail 'extension isolated by hospital'
has "$(manage "$ACT1" NULL EXTEND 3 'Verified complimentary grant')" '"replayed": true' 'extension replay harmless'
has "$(manage "$ACT4" NULL EXTEND 3 'Stale form')" 'reload the dashboard' 'stale action rejected'
has "$(manage "$ACT2" "'$ACT1'" SUSPEND NULL 'Verified administrative suspension')" '"facilityStatus": "SUSPENDED"' 'suspension recorded'
has "$(api "$H" "SELECT cloud_core.horama_access(false)")" '"status": "UNAVAILABLE"' 'suspension wins over complimentary grant'
[[ -z "$(api "$H" "SELECT cloud_core.horama_access(false)->>'complimentaryUntil'")" ]] || fail 'no grant while suspended'
[[ -z "$(api "$H" "SELECT cloud_core.horama_pay_link()")" ]] || fail 'suspended cannot initiate payment'
has "$(manage "$ACT4" "'$ACT2'" EXTEND 3 'No extension while suspended')" 'current facility status' 'suspended facility cannot get extension'
has "$(manage "$ACT3" "'$ACT2'" REINSTATE NULL 'Verified reinstatement')" '"facilityStatus": "ACTIVE"' 'reinstatement recorded'
[[ "$(api "$H" "SELECT cloud_core.horama_access(false)->>'complimentaryUntil'")" == "$UNTIL" ]] || fail 'unexpired grant restored'
[[ "$(snapshot)" == "$OLD_LEDGER" ]] || fail 'owner action changed commercial ledger'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_facility_actions WHERE hospital_id='$H'")" == 3 ]] || fail 'exactly three audit events'
[[ "$(ci -c "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='cloud_core.horama_facility_actions'::regclass")" == t ]] || fail 'audit RLS forced'
has "$(ops "SELECT cloud_core.horama_operator_management($OX,NULL,50)->'actions'")" 'Verified reinstatement' 'audit visible to responsible operator'
[[ "$(ops "SELECT cloud_core.horama_operator_management('$OTHER','$OTHER_SESSION',NULL,50)->'actions'")" == '[]' ]] || fail 'overview-only role cannot read audit reasons'
has "$(ops "SELECT cloud_core.horama_operator_management($OX,NULL,50)->'controls'->'$H'")" '"canManage": true' 'management capability'
# Shift ONLY the disposable paid fixture clock to prove ordinary overdue date remains visible,
# even while a complementary grant permits clinical access.
ci -c "UPDATE cloud_core.subscriptions SET period_start=now()-interval '1 month 8 days',period_end=now()-interval '8 days' WHERE hospital_id='$H'" >/dev/null
WATCH=$(ops "SELECT cloud_core.horama_operator_management($OX,NULL,50)->'watch'")
has "$WATCH" 'ci-okafor' 'overdue hospital in watch'
has "$WATCH" '"overdue": true' 'overdue flag'
has "$(api "$H" "SELECT cloud_core.horama_access(false)")" '"status": "PAST_DUE"' 'billing status remains overdue during complimentary entitlement'
[[ "$(api "$H" "SELECT cloud_core.horama_access(false)->>'complimentaryUntil'")" == "$UNTIL" ]] || fail 'courtesy entitlement separate from overdue commercial state'
echo "PASS: authorized owner extension, audited suspend/reinstate, isolation, stale/replay protection, unchanged billing ledger and overdue monitoring"


# Renewal email controls: use the disposable H fixture, never a mail provider.
ci -f staging-qa/20261225_horama_renewal_reminders.sql
EMAIL=owner@ci-okafor.ng
pref(){ ops "SELECT cloud_core.horama_reminder_preference($OX,'$H','$1',$2)"; }
claim(){ ops "SELECT cloud_core.horama_reminder_claim()"; }
finish(){ ops "SELECT cloud_core.horama_reminder_finish('$1','$2')"; }
[[ -z "$(claim)" ]] || fail 'no automatic opt-in'
has "$(ops "SELECT cloud_core.horama_reminder_preference('$OTHER','$OTHER_SESSION','$H','$EMAIL',true)")" 'Billing operator' 'overview-only cannot opt in'
has "$(api "$H" "SELECT cloud_core.horama_reminder_claim()")" 'permission denied' 'tenant cannot claim reminders'
has "$(ops "SELECT * FROM cloud_core.horama_reminder_deliveries")" 'permission denied' 'no direct operator ledger access'
has "$(pref stale@example.invalid true)" 'Owner changed' 'confirmed recipient required'
has "$(pref "$EMAIL" true)" '"enabled": true' 'responsible human opts in'
has "$(pref "$EMAIL" true)" '"enabled": true' 'same preference replay'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_reminder_preferences WHERE hospital_id='$H'")" == 1 ]] || fail 'duplicate preference audit'
[[ -z "$(claim)" ]] || fail 'no ancient overdue or historical receipt/suspension notification'
# Shift disposable paid fixture only; each window is tested with an exact current period.
shift_due(){ ci -c "UPDATE cloud_core.subscriptions SET period_start=now()-interval '20 days', period_end=now()+interval '$1' WHERE hospital_id='$H'" >/dev/null; }
shift_due '6 days'
LEDGER=$(snapshot)
# Independent provisioning sessions contend on one event: exactly one receives the claim.
A_FILE=$(mktemp);B_FILE=$(mktemp)
claim >"$A_FILE" & P1=$!;claim >"$B_FILE" & P2=$!;wait "$P1";wait "$P2"
BOTH=$(cat "$A_FILE" "$B_FILE");rm -f "$A_FILE" "$B_FILE"
has "$BOTH" '"kind": "DUE_7"' 'seven-day milestone claimed'
has "$BOTH" "$EMAIL" 'correct current owner'
[[ "$(ci -c "SELECT count(*) FROM cloud_core.horama_reminder_deliveries WHERE hospital_id='$H'")" == 1 ]] || fail 'concurrent duplicate'
D=$(ci -c "SELECT id FROM cloud_core.horama_reminder_deliveries WHERE hospital_id='$H'")
[[ "$(finish "$D" ACCEPTED)" == t ]] || fail 'record acceptance'
[[ "$(finish "$D" FAILED)" == f ]] || fail 'final result immutable'
[[ -z "$(claim)" ]] || fail 'accepted cannot replay'
[[ "$(snapshot)" == "$LEDGER" ]] || fail 'reminder changed billing ledger'
for SPEC in '2 days|DUE_3' '-1 hour|DUE_NOW' '-145 hours|GRACE_END_SOON' '-169 hours|PAST_GRACE'; do
 shift_due "${SPEC%|*}";K="${SPEC#*|}"
 J=$(claim);has "$J" "\"kind\": \"$K\"" "$K milestone"
 D=$(ci -c "SELECT id FROM cloud_core.horama_reminder_deliveries WHERE hospital_id='$H' AND kind='$K'")
 [[ "$(finish "$D" UNKNOWN)" == t ]] || fail 'unknown result recorded'
 [[ -z "$(claim)" ]] || fail 'unknown result never replayed'
done
# Current owner changes: even a still-enabled old preference must stop sending.
shift_due '5 days'
has "$(ops "SELECT cloud_core.horama_change_owner($OX,'ci-okafor','ci-notice-owner@example.invalid','CI owner change')")" '"newEmail": "ci-notice-owner@example.invalid"' 'owner changed'
[[ -z "$(claim)" ]] || fail 'old recipient prevented'
has "$(ops "SELECT cloud_core.horama_reminder_overview($OX,NULL,50)")" '"changed": true' 'reverification visible'
EMAIL=ci-notice-owner@example.invalid
has "$(pref "$EMAIL" true)" '"enabled": true' 'new recipient confirmed'
has "$(claim)" "$EMAIL" 'new owner receives new event'
has "$(pref "$EMAIL" false)" '"enabled": false' 'opt out'
shift_due '4 days'
[[ -z "$(claim)" ]] || fail 'opt out prevents send'
has "$(pref "$EMAIL" true)" '"enabled": true' 'opt back in'
# An actual administrative suspension, not mere grace expiry, triggers the suspension notice.
SUSP=$(ci -c "SELECT gen_random_uuid()");REIN=$(ci -c "SELECT gen_random_uuid()")
has "$(manage "$SUSP" "'$ACT3'" SUSPEND NULL 'CI notification fixture')" '"facilityStatus": "SUSPENDED"' 'actual suspension'
has "$(claim)" '"kind": "SUSPENDED"' 'suspension notice'
[[ -z "$(claim)" ]] || fail 'suspended facility has no renewal prompt'
has "$(manage "$REIN" "'$SUSP'" REINSTATE NULL 'CI fixture reinstated')" '"facilityStatus": "ACTIVE"' 'reinstate fixture'
# A newly recorded receipt corresponding to the current period (fixture timestamps only).
ci -c "UPDATE cloud_core.subscriptions s SET period_start=i.period_start,period_end=i.period_end FROM cloud_core.subscription_invoices i JOIN cloud_core.subscription_receipts r ON r.invoice_id=i.id WHERE s.hospital_id='$H' AND i.hospital_id=s.hospital_id AND r.id=(SELECT id FROM cloud_core.subscription_receipts WHERE hospital_id='$H' ORDER BY recorded_at DESC LIMIT 1); UPDATE cloud_core.subscription_receipts SET recorded_at=clock_timestamp() WHERE id=(SELECT id FROM cloud_core.subscription_receipts WHERE hospital_id='$H' ORDER BY recorded_at DESC LIMIT 1)" >/dev/null
has "$(claim)" '"kind": "RENEWED"' 'new recorded payment confirmation'
has "$(pref "$EMAIL" false)" '"enabled": false' 'disarm fictional reminder preference'
[[ "$(ops "SELECT cloud_core.horama_reminder_overview('$OTHER','$OTHER_SESSION',NULL,50)->'history'")" == '[]' ]] || fail 'overview only cannot see delivery history'
[[ "$(ci -c "SELECT count(*) FROM pg_class WHERE oid IN ('cloud_core.horama_reminder_preferences'::regclass,'cloud_core.horama_reminder_deliveries'::regclass) AND relrowsecurity AND relforcerowsecurity")" == 2 ]] || fail 'forced RLS'
echo "PASS renewal reminder opt-in, current recipient, five date milestones, concurrent dedupe, ambiguous result, suspension, receipt confirmation and RLS"
