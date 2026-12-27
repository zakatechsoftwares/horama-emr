# Deployments — Railway services, branches and responsibilities

Updated 25 Dec 2026 by ChatGPT. Values of secrets are never recorded here.

## 27 Dec 2026 — isolated payment pilot

[Railway project zakatech-emr-payment-pilot](https://railway.com/project/d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea), environment payment-pilot. Isolated infrastructure branch codex/payment-pilot-infrastructure-20261226 from 595a2d03 with reviewed #92 at 8d735e89 and L19 credit status REVERSED. PR #92 remains draft at 79c54be3.

- pilot-web 830aa1f5 · [Hospital A sign-in](https://pilot-web-payment-pilot.up.railway.app/login?hospital=payment-pilot-a)
- pilot-api 80c983d9 · [API health](https://pilot-api-payment-pilot.up.railway.app/health). Public X-Real-IP overwrite passed. API restricted to a two-hour owner-opened window and currently closed.
- Postgres · private zakatech_cloud_payment_pilot, dedicated volume, no TCP proxy. pilot-init 466452d4 verified then disarmed, no-op command, restart NEVER and admin references removed. Private pilot-api volume holds Railway PostgreSQL-generated material, with separate factor and merchant keys. Keep these volumes isolated and restrict Railway SSH to the owner.
- [Owner guide](https://github.com/zakatechsoftwares/horama-emr/blob/dbb44932/cloud/payment-pilot/OWNER.md). Owner enrols privately. Hospital administrator supplies only hospital-owned Paystack TEST details. Confirm provider support for the restricted key and separate webhook signing secret before testing. Stop if unavailable. No account left active, authenticated staff session and actual TEST payment/refund still pending. Only fictional data. No staging, sample, client-horama or Enterprise access. No live payment approval. Railway usage may accrue while provisioned.

## 25 Dec 2026, evening WAT — ChatGPT/Codex, owner controls deployed to Cloud staging

- [PR #205](https://github.com/zakatechsoftwares/horama-emr/pull/205) merged into `saas-platform` at `d0edc26e719fe5bc97bdabff7c74a909230409d2`. Exact reviewed head `7ac5d70e813be74c36274b8e8f341d7433497c80`, [CI #51818205405](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51818205405), all four jobs passed. PR #204 superseded and closed; regression coverage retained.
- Owner controls: audited complimentary temporary full access (no paid-period/invoice status changes), suspension including existing staff sessions, reinstatement subject to actual entitlement, renewal watch; ordinary seven-day grace remains read-only, post-grace reactivation starts a fresh paid month. Authenticated browser acceptance in CI used a fictional hospital; no real subscriber was suspended, granted access, or charged. New authenticated controls were not manually exercised on live staging.
- Cloud staging only: fresh native backup `7a475cf3-8961-48cd-a5a9-16a5d8723181` (994 MB, 17:23 UTC). One-off migration helper branch `codex/staging-owner-controls-rollout-20261225` commit `53b303e779806930c990b0c3dcdb8384c486e02d` executed the reviewed migration `staging-qa/20261225_horama_owner_controls.sql`. Private restored-copy rehearsal `41091df2-9854-468f-825a-a964e569f011` passed hospital, subscription, invoice, receipt, charge and DB security checks and removed the disposable copy. Explicit apply `7cae03d0-9d8d-40ee-b798-8f62d559e8aa` passed (17:27 UTC); disarm `961a26ab-e2da-48e2-8f91-d0cf303feac4` passed before merge. Helper is not merged, and temporary privileged configuration was disarmed.
- Railway project `352c0475-0844-49d9-8e2f-a7130cfa86c5`, staging environment `8191156f-0889-4eac-b9ef-3872603d7832`: new API `1daab09d-e0d4-4810-9391-c00cb87eb3bb`, operator `2e66cf4b-c3ce-4ec3-9edb-98086b116053`, legacy frontend `bcb894bb-3ba4-4c07-bf18-b170d139f505`, init `9ef0b27c-3066-4fea-872b-049d936dcb04` all SUCCESS at merged SHA. Existing Cloud web and PostgreSQL deployments remained online. Final environment status: all six online, no critical/warning issues, no pending work; recent API/operator/init logs reported no error-level lines.
- Owner portal: https://cloud-operator-staging.up.railway.app/. No new permanent infrastructure, Enterprise branch, live client-horama, provider API, or real hospital business records changed. Next: automated renewal reminders (separate opt-in/dedupe/delivery design), then outstanding payment provider sandbox readiness; do not activate providers or touch production without approval.

## 25 Dec 2026, 15:14 WAT — ChatGPT/Codex, post-grace reactivation deployed to Cloud staging

- [PR #201](https://github.com/zakatechsoftwares/horama-emr/pull/201) merged into **saas-platform** at `c7ee12613ff7a97a5f6e8b8de7401a8e9eeaa96e`. [CI run #51797147611](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51797147611): all four jobs passed (cloud-web-check, empty-cloud-bootstrap, isolation, access-http).
- Railway staging only (project `352c0475-0844-49d9-8e2f-a7130cfa86c5`, environment `8191156f-0889-4eac-b9ef-3872603d7832`): fresh native database backup `4226a046-e5ba-4f61-85c4-304ed10ab974` (990 MB, 14:03 UTC). Explicit migration helper verified staging/CI target guard, restored a logical backup to a unique disposable private database, applied migration there, checked billing/hospital hashes and security, and removed the copy. Drill deployment `38f7e937-31f2-4bdd-aca0-ff1631aaf031` logged both PASS lines at 14:13 UTC.
- Explicit apply deployment `8d95acdb-5a63-49e6-be8c-a93e2826b047`: PASS staging reactivation migration installed; new schema and security verified (14:14 UTC). Helper disarmed again, deployment `68b98f44-ee6c-427f-83c5-dbe27bb9acdd` logged disarmed. All six staging services online, no outstanding environment work. Cloud app deployments: API `d97cf349-97d2-4b11-9a12-afc99b3c3c82`, operator `754792f2-fb57-4b5b-8f20-2170fe131dfa`, web `b07c57f8-3d00-435e-bc0d-0f6475f2a455`, existing frontend `117925ed-1ee4-4a4e-86de-20347f5db2f7`.
- Approved billing rule: seven-day grace is view-only; after grace, verified reactivation starts a new paid month without billing inactive months. Historical amounts/periods and receipts retained; superseded invoices excluded from active dues. CI covers exact-amount and duplicate/inactive facility reconciliation. No live payment or provider checkout was attempted, no production deployment, no Enterprise changes. The next acceptance step is a fictional-hospital browser lifecycle test; then owner suspension/reinstatement and renewal reminders. No new SaaS infrastructure.

## 25 Dec 2026, afternoon — ChatGPT/Codex, post-grace reactivation draft

[Draft PR #201](https://github.com/zakatechsoftwares/horama-emr/pull/201), branch `codex/cloud-post-grace-reactivation-20261225`, addresses owner-approved [issue #199](https://github.com/zakatechsoftwares/horama-emr/issues/199). New explicit staging/CI-only migration `staging-qa/20261225_horama_reactivation.sql` repairs missed renewal invoices, returns one quoted monthly amount, preserves read-only access until exact provider verification, retains original dues/period for payments during seven-day grace, and creates one fresh Lagos-calendar month beginning at verified reactivation time after grace. Original unpaid invoice retained with same amount and period plus an explicit replacement pointer; metrics, plan settings, both exports and both billing portal projections treat superseded invoices as history, not additional arrears. Payment attempt/settlement share the hospital subscription lock; facility state is locked during settlement. Unexpected additional verified transactions, non-active facilities, and conflicts require reconciliation instead of activation; owner dashboard shows evidence. Review resolution/refund is still manual and outside this draft; no automatic payout/refund or production switch. Paid receipts are not rewritten.

Local operator dashboard, 12 registration/payment-page mock tests (JWT fail-closed test stub, no JWT call), and shell syntax passed. CI #51795140907 had 3/4 complete and the full disposable test passed concurrent quote/settlement, duplicate review persistence, fresh-month timing and receivable metrics assertions, then stopped at native export due to missing migration 124 fixture policy. Fixed by explicitly requiring reviewed migration 124 before applying and installing the existing dependency only in the disposable fixture when absent (no authorization weakening). Latest head `757d428` [CI #51795660600](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51795660600) passed all four jobs at the exact final head, including the final disposable PostgreSQL reactivation test (concurrent verification, ledger metrics/exports, grace crossover, and suspension). No code merge, schema changes, staging deployment, provider calls, real payments, infrastructure changes or Enterprise changes. Keep PR #201 draft until CI, migration/rollback and reconciliation review are complete. PR #92 remains separately gated on hospital-owned TEST provider accounts.

**Controlled staging rollout checklist, not executed:** verify migration 124 and correct Cloud staging database; take a current backup and restore it into a disposable test database, rehearse migration and exact access/reconciliation checks without production credentials; verify no unexpected open/ambiguous invoice or reconciliation states using aggregate counts only. Review SQL and confirm the operation is staging-only. Merge compatible UI/API code and verify Railway release, then apply explicit transactional migration using reviewed installer procedure (not automatic bootstrap). Confirm the source and replacement invoice relation, one receipt and one month, no cross-tenant access, signature/amount validation, grace boundary, existing sign-up, logs and all services online. Stop on mismatch; never revert or delete settled financial evidence. Before applying any migration, establish a backup/rollback plan; after a verified reactivation, prefer a forward correction retaining source invoices, replacement links, receipts and review records. Do not enable commercial/live collection until independent reconciliation and provider safeguards are approved.

## 25 Dec 2026, afternoon — ChatGPT/Codex, registration confirmed, hospital directory, read-only grace

The owner confirmed that the hospital registered successfully after PR #195; this is an owner report, not a fresh inspection of the hospital's records. No real hospital/patient data was accessed. [PR #197](https://github.com/zakatechsoftwares/horama-emr/pull/197), branch `codex/cloud-operator-hospital-directory-20261225`, merged to `saas-platform` at `5708ed4`. The operator dashboard now shows the public registration link, each canonical hospital code and its clinical staff sign-in URL, separates facility and commercial status, and provides the sign-in URL after approval. Operator + legacy frontend deployments `7f0b3fe5-b4db-487e-a4fe-bbf70e6587c1` and `1a1884fe-c403-4642-9ee7-2017c839ab2e` both SUCCESS. [CI #51792310182](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51792310182): all four jobs passed; local operator dashboard fixture tests passed. No authenticated live owner browser test was performed.

Owner explicitly requested seven-day **read-only grace** and chose restart of a new paid month from reactivation date after grace, no charge for inactive time. [PR #198](https://github.com/zakatechsoftwares/horama-emr/pull/198), branch `codex/cloud-read-only-grace-20261225`, merged to `saas-platform` at `6a1cb8f`; Railway Cloud API deployment `6d7a4262-28b2-49d8-9d50-2c95fccf06b6` SUCCESS. Full paid access ends at exact payment due instant; grace is view/print/sign-in and authorized renewal only (no new or edited clinical records), including first monthly invoice after setup. After grace, existing read-only access continues for continuity of care unless separately suspended by operator; verified renewal restores full access. Cache capped at expiry; access policy and HTTP tests cover due and grace boundaries, read-only mutation rejection and Enterprise bypass. [CI #51792531488](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51792531488): all four jobs passed. No real payment or live expiry rehearsal; sandbox only.

**Next blocker:** [Issue #199](https://github.com/zakatechsoftwares/horama-emr/issues/199) tracks implementing the agreed fresh-month reactivation. Current post-grace payment links/invoices can become unavailable, and existing settlement expects contiguous periods. Do not treat fresh-month restart as implemented. Build audited invoice supersession, verified provider settlement, race/idempotency/late-payment and exact WAT cutoff tests in disposable database, then review migration before staging. Continue to keep merchant [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92) unmerged/unactivated pending actual hospital-owned TEST accounts and migration approval. No database/schema changes or new infrastructure in this checkpoint; no Enterprise branches/deployments touched. All Cloud services were online at read-back.

## 25 Dec 2026, late morning — ChatGPT/Codex, hospital sign-up validation feedback repaired

Owner reported mobile registration showing “This request is invalid or expired.” Railway operator logs confirmed three HTTP 400 invalid events around 11:08–11:11 WAT and no code-sent event in that window; exact rejected field is unknown (logs intentionally exclude submitted details). Generic validation originally conflated malformed initial fields and invalid/expired challenges. [PR #195](https://github.com/zakatechsoftwares/horama-emr/pull/195) on `codex/cloud-registration-feedback-20261225` adds field-specific feedback, safely escaped retained inputs, mobile-friendly hospital-code guidance and canonical lowercase/space-to-hyphen formatting; retains email verification, single-use code/review, expiry and all rate limits. 11 isolated registration tests passed, and all four [CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51768979389) succeeded. Merged into `saas-platform` at `bb1f773`.

Railway staging operator `591fe0ca` and legacy frontend `13150b5f` SUCCESS, all six services online with no pending work. Live browser test with an intentionally invalid fictional code showed the exact field error and preserved input; log `invalid-form:slug`, no email or hospital registration. Owner may retry at https://cloud-operator-staging.up.railway.app/apply using a new registration. A successful real mailbox verification in the reported user's session was not performed. Staging remains fictional-data only; no Enterprise, provider, production or database changes. No personal details or secrets recorded.

## 25 Dec 2026, morning — ChatGPT/Codex, Cloud renewal deployed and merchant draft reconciled

- [PR #25](https://github.com/zakatechsoftwares/horama-emr/pull/25), branch `codex/renewal-dates-20261215`, was reconciled with SaaS `4d3035c` at head `dd39b39`. Renewal notices now identify the actual monthly due date and the distinct seven-day grace cutoff in WAT, including the first monthly payment after setup and ordinary renewals. No entitlement, pricing, billing or trial policy changed. Exact boundary tests and compiled Cloud/Enterprise middleware regressions passed; all four jobs in [CI 51751205443](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51751205443) succeeded. Merged into `saas-platform` as `21c47a6`. Railway staging cloud-horama-api deployment `55e52982` SUCCESS, startup isolation check passed. Web, operator, legacy frontend and init auto-deploys were SKIPPED (unchanged paths); prior releases remain online. All six staging services are online, zero pending work. No database migration required by this PR.
- [Draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), ChatGPT/Codex-owned `codex/cloud-merchant-payments-20261217`, updated to `69b480f` against SaaS `4d3035c` (39 intervening base commits reconciled); preserved current plan tests, thumbprint settings, API and lockout changes. All 38 mock tests passed locally; all four [CI 51751387732](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51751387732) jobs succeeded, including restricted DB, signed notification, cross-ledger security and fictional cashier browser tests. PR still mergeable after #25, which has no overlapping paths. **Keep draft:** do not merge, apply merchant migrations to shared staging, activate live payments or reuse Zakatech subscription credentials until reviewed and explicitly authorised. Real hospital-owned TEST accounts remain unavailable; test providers and settlement end-to-end when supplied. No provider call or real transaction was made.
- Next: verify current staging administrator renewal banner/Pay button with an approved fictional tenant and no real funds; then review #92 migration ordering and real-provider test readiness (Paystack, Flutterwave, Monnify and Moniepoint POS). Do not repeat completed clinical walkthroughs. No Enterprise, sample or other production deployment was changed. No credentials recorded. ChatGPT/Codex retains #92; Claude should use another branch until explicit handover.

## 25 Dec 2026, morning — ChatGPT/Codex, Horama infusion and IV fluid rate histories deployed

Owner asked to resolve PRs #167 and #170 first. **Both are merged into `client-horama` and deployed**, in dependency order. No changes to `saas-platform`, sample, other Enterprise hospitals, or provider configuration.

- Reviewed and hardened the two handed-over PR branches: `claude/horama-infusion-rates` (head `af46960`) and `claude/horama-fluid-rates` (head `452d5ee`). Serializable transactions cover rate changes, stops and ICU stay ending; a serialization conflict returns 409 rather than committing stale previous values. Historical ICU rate/dose remains unknown when not recorded, original notes remain visible, and earlier infusion history is accessible after the stay ends. Ward starts verify that the prescription belongs to the admission and chart reads filter by admission. No live patient used for testing.
- [PR #167](https://github.com/zakatechsoftwares/horama-emr/pull/167) merged `c8e8898`. [CI run 51749612281](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51749612281): clinical and SDK checks SUCCESS. API `cd76722c`, web `b5dbfaa5` SUCCESS; startup logs confirm migration `20261222210000_icu_infusion_changes` applied.
- [PR #170](https://github.com/zakatechsoftwares/horama-emr/pull/170) merged `14caa72` only after #167 deploy succeeded. [CI run 51749750587](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51749750587): clinical and SDK checks SUCCESS, including ward-fluid regression and web typecheck. API `291f4ade`, web `65fb2693` SUCCESS; startup logs confirm migration `20261222230000_iv_fluid_changes` applied. API 29 requests and 0 HTTP 5xx in initial observation; web 0 requests in that window, so clinical browser acceptance remains outstanding.
- Production Railway project practical-laughter / production: fresh database volume backup `Pre-infusion-history-migrations 2026-12-25` completed at 07:46 UTC before either merge. Postgres online, one pre-existing warning, no critical notifications; no backup schedule changed, no staged configuration applied. Original rates/doses not invented.
- Tests include mocked transaction conflict and duplicate-stop regressions; real concurrent database/browser clinical sign-off not yet performed. Sample and Cloud still have their earlier versions; review whether to port the audit hardening separately. Do not introduce ICU/HDU into Cloud. Next Cloud task: subscription acceptance and PRs #25/#92.

## 20 Dec 2026, night — Claude, Horama fingerprint readers

- **Live Horama web (owner approved):** `b357439` (PR #135) deployed with SUCCESS. The API was skipped (no backend change).

## 20 Dec 2026, night — Claude, Cloud migration 135 (IV fluids)

- **Cloud staging:** `saas-platform` `54d74e2` (PR #133) deployed. Migration 135 installed by `cloud-staging-init`, which was then disarmed.

## 20 Dec 2026, evening — Claude, specialty modules to Horama and Cloud staging

- **Live Horama (owner approved):** `ab7f62d` (PR #130) deployed with SUCCESS on both services. Prisma migrations for ICU/HDU, Dialysis, Fertility, ENT and fertility auto-close applied. 0 HTTP 5xx afterwards.
- **Cloud staging:** `dae70e8` (PR #131) deployed with SUCCESS. Cloud migration 134 (Fertility, ENT) installed by `cloud-staging-init`, which was then disarmed.

## 20 Dec 2026 — Claude, sample: MEOWS/QR and four specialty modules

- **sample-emr:** PR #121 (MEOWS and discharge QR, `fe2824d`), #122 ICU/HDU, #123 Dialysis, #124 Fertility, #125 ENT (`42711b1`). Both sample services deployed with SUCCESS after each merge. Migrations `20261220090000_meows_avpu`, `…140000_icu_hdu`, `…160000_dialysis`, `…180000_fertility` and `…200000_ent` were applied on start.
- **No change to live Horama or Cloud staging in this step.**

## 20 Dec 2026 — Claude, MEOWS and discharge summary QR

- **Live Horama (client-horama, owner approved):** `dc49606` deployed with SUCCESS on both services. Prisma migration `20261220090000_meows_avpu` applied.
- **Cloud staging:** `saas-platform` `97ae0a0` deployed with SUCCESS. Cloud migration 133 installed by `cloud-staging-init`, which was then disarmed.

## 19 Dec 2026 — Claude, staging: plans PR #112 and migration 132

`saas-platform` `cd7ade3` deployed to staging with SUCCESS on all services. Migration 132 was installed by `cloud-staging-init`, which was then disarmed. No production or Enterprise change.

## 19 Dec 2026 — Claude, staging: hotfix PR #110

`saas-platform` `4a297a8` deployed to staging (API, operator and frontend SUCCESS). It casts the `void` results of the migration 128 functions to text. No production or Enterprise change.

## 19 Dec 2026 — ChatGPT, Phase 6 fictional browser pilot PASSED (live payments still blocked)

Phase 6 fictional hospital browser pilot PASSED; run 50478907966 on ba7efc7ff21cfe4c13e43a3f5f37e9352993b9db. All 4 jobs passed; 38/38 unit tests; signed synthetic provider notifications, external finance/replay/race/rollback and cross-ledger guards, actual Next.js Chromium sign-in with real auth router and restricted DB; 401 wrong password, 429 lockout/Retry-After in second hospital, first hospital sign-in unaffected. Cash/POS/transfer wallet 100+125+75=300, repeated reference denied; POS partial invoice 200/1000, overpayment blocked; accountant read only; wallet deduction 100 gave wallet 200, invoice paid 300, due 700; no external integration. Corrected void function deserialization in durable login throttle (migration 128 already in base), no scope/permission or DB migration change. Base Cloud staging may be affected; coordinate auth-only fix separately, no staging/Enterprise deployment, no live or sandbox gateway activation. Real hospital-owned test credentials, actual Resend delivery, provider/terminal and clinical/HMO/reconciliation/reversal security gate remain. Keep draft unmerged. [Successful CI evidence](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50478907966). [Draft #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), active branch `codex/cloud-merchant-payments-20261217`; earlier run 50468736173 attempt 2 exposed real 500 sign-in from Prisma 5's unsupported void column. Fixed both failure/success functions with text casts and real lockout regression; no weakened rate limit. ChatGPT retains branch until explicit handover; Claude should avoid editing it. No live credentials or real patients used. No deployment or billing settings changed.

## 19 Dec 2026 — ChatGPT, Phase 6 fictional browser payment pilot (CI billing blocked)

Owner confirmed no separate hospital-owned provider sandbox accounts yet; proceed only with fictional-hospital testing. Code branch `codex/cloud-merchant-payments-20261217` [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), latest head `c02a6db`. [Pilot plan and evidence](https://github.com/zakatechsoftwares/horama-emr/blob/c02a6db6ba0a73c852eb0aab7e5de2c3df4523f6/docs/cloud/PAYMENT_PILOT.md). Added real Cloud Next browser rehearsal using restricted disposable PostgreSQL, real auth and manual payment controllers, simulated presentation-only endpoints; no external network from browser, no true email or provider interactions. First [run #50468117775](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50468117775): three jobs passed, isolation reached browser after passing previous payment/DB tests; browser form submitted before hydration, and unscoped Prisma disconnect masked timeout. Fixed hospital readiness wait and tenant-scoped cleanup, Cloud-only sign-in readiness and invoice guidance for single external advance receipt: fund wallet once then pay invoice by internal wallet deduction. Do not record a reference twice. Added internal wallet deduction assertion; local browser script syntax checked, no full retest yet. [Corrected run #50468736173](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50468736173) stopped before ALL four jobs started; GitHub UI annotations explicitly say account payments failed or spending limit must be increased. Owner must check GitHub Billing & plans; do not change billing without owner approval. Then rerun the exact corrected commit, fix any new actual browser errors, confirm results before further pilot. No Railway or Enterprise mutation; staging API Resend variables present by name but email delivery remains untested. No merge or live activation; actual hospital-owned test accounts, isolated real email, Moniepoint terminal, clinical/HMO/reconciliation/reversal, scope/MFA and independent review remain gates. Claude: do not edit this active branch unless handed over again.

## 19 Dec 2026 — Claude, staging: PR #99 and migration 128

`saas-platform` `c6885a3` deployed to staging with SUCCESS. Migration 128 was installed by `cloud-staging-init`, which was then disarmed. No production or Enterprise change.

## 19 Dec 2026 — ChatGPT, Phase 5 payment security review and hardening

Code branch `codex/cloud-merchant-payments-20261217`, [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), head `ea786d2`; detailed [PAYMENT_SECURITY_REVIEW.md](https://github.com/zakatechsoftwares/horama-emr/blob/ea786d2f3303e0ad82ab12e9144eb72763479516/docs/cloud/PAYMENT_SECURITY_REVIEW.md). **NO GO for live payments.** Migration 131 adds tenant-scoped append-only normalized collection/reference reservations across invoice, family, wallet and already-returned cash refunds; Cloud invoice financial effects now commit atomically under row locks, exact amounts/confirmed HMO patient liability and active cashier checks; manual wallet refunds have unique reference, explicit attestation and balance CAS. Merchant step-up DB quota (10 confirmations/15 minutes including successes), active DB role checks in writes, tenant-keyed notification cache, Cloud report clearance scoped to bill; no live credentials or automatic payouts. Monnify's official docs say test notifications are unsigned, so setup of sandbox callback disabled and manual independent verification retained (signed mock HTTP test is not proof of actual provider callbacks). Paystack collection-only scope evidence and MFA, Flutterwave live full-access key not accepted, Monnify scope and terminal ownership evidence remain gates. Enterprise deployments and service environments unchanged. Local 37/37 mocked/pure tests; ten changed TS/TSX syntax checks. [Latest run #50461215734](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50461215734) passed all four checks (empty-cloud-bootstrap, isolation, cloud-web-check, access-http) on exact head `ea786d2`; 37/37 tests and restricted PostgreSQL HTTP rehearsals for payment and outgoing-finance isolation, replay/race, rollback and durable confirmation passed. Provider responses and email were mocked; real hospital sandbox and browser/terminal/email verification remain pending. Prior #50459902398 stopped with unrelated hospital-portal segmentation fault before new outgoing finance HTTP test. No weakening of CI. Claude owns migration 128/PR #99; merge coordination required. Do not merge or deploy #92 until real email/browser workflow tests, independently verified provider sandbox/account permissions and clinical/HMO/settlement/reversal review pass. No live activation approval requested or granted.

## 19 Dec 2026 — ChatGPT, external finance payment recording

Active code branch `codex/cloud-merchant-payments-20261217`, [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), code head `928246c`. Responded to Claude’s finance review: Cloud single/bulk expenses and payroll now record already-completed bank/POS/cash payments, never initiate disbursements. Active proprietor attests to each positive exact amount and unique external receipt/transfer reference, confirms batch with a short-lived emailed code bound to hospital/actor/records/amounts/methods/references. Durable rate/attempt limits and migration 130 tenant-scoped challenge and append-only receipt constraints; atomic PAID status plus receipt. No shared wallet, payout PIN or bank lookup in Cloud; bank details must be checked outside EMR. Approved requisitions create pending expenses atomically, not falsely paid expenses; Cloud file receipt endpoints disabled. Enterprise paths unchanged. 33/33 locally run mocked/pure tests and nine TS/TSX syntax checks passed; full type/build, restricted SQL and browser/email/HTTP verification not run locally. New restricted SQL tests wired into CI; previous CI was blocked before any executed steps by GitHub billing, new run pending. No merge, deployment, schema mutation, provider calls or real transactions. Remain on draft until CI succeeds and integration review passes. Claude owns PR #99 and migration 128; do not edit it; our webhook migration 129 and external recording migration 130 need coordinated rebase after #99. Next: full build and HTTP OTP authorization, replay/race/rollback and two-tenant tests; verify requisition and finance UI with real test email, then actual hospital-owned provider sandbox accounts and Moniepoint POS terminal proof; operational clinical ledger/reversals/settlement/MFA remain gates. Patient collections and Zakatech subscription billing remain separate. No Enterprise changes.

**Verification follow-up (19 Dec):** Latest draft head `4e5522a` includes an actual JWT/role + restricted PostgreSQL external-finance HTTP rehearsal (mock email only). Run #50459610369: empty bootstrap, access/backend build, web typecheck, restricted SQL migration 130 and three-provider signed webhook HTTP rehearsal passed (two tenants, replay, amount, revoke, clinical ledgers unchanged). Newly added finance HTTP test stopped on missing compiled `@emr/shared` in the isolation job, before any HTTP assertions; fixed shared-build step. [Newest rerun #50459902398](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50459902398) in progress at handover. Do not merge/deploy until it passes, then test actual email/browser and real hospital-owned provider sandboxes; no staging or Enterprise changes. No action needed from owner on previous billing blocker while Actions is running.

## 17 Dec 2026, late — ChatGPT, sandbox merchant notifications

Active code branch `codex/cloud-merchant-payments-20261217`, [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), head `8e541f6`. Previous checkout commit `4a742b5` passed all four CI jobs. Current increment: 27/27 local mocked tests plus TS/TSX syntax checks pass. Added actual restricted PostgreSQL/Prisma and loopback HTTP rehearsal with mocked providers; **not yet run** because the first Actions run failed before any steps (same billing blocker Claude documented). Rerun after billing is corrected.

Sandbox-only notification endpoints for Paystack (separate timestamped HMAC secret), Monnify (sandbox HMAC), Flutterwave (V3 shared verif-hash + mandatory provider re-query). Admin password-confirmed encrypted endpoint configuration/rotation/revoke and audit, current credential/endpoint generation checks, independent exact transaction verification and atomic test receipt provenance; no clinical posting. Migration **129** reserved for this branch; Claude's PR #99 owns 128, so rebase and reconcile migration list/CI when both reviewed. Preserve Claude's durable throttle work; switch merchant reauth after merge. Reviewed Claude's PR #92 comment: expense/bulk/payroll manual paid-outside reference path and Moniepoint sandbox terminal proof still open.

Railway read-only inspection: staging healthy and all Cloud app services remain on `saas-platform`, no hospital merchant sandbox flags configured. No provider credentials available for isolated test account, no deployment/mutations, no real provider calls and no live funds or patient postings. Do not reuse the platform subscription Monnify account. Continue with isolated test deployment/actual sandbox callbacks when the owner can securely configure provider test accounts; real posting with clinical ledger/queue/HMO, permission proof/MFA, refunds/reversals, settlement and finance fallbacks remain gates. Cloud text-only and Enterprise untouched. Keep feature branch ChatGPT-owned, no parallel edits until handover.

## 17 Dec 2026 — ChatGPT, sandbox checkout and reconciliation increment

Records branch `codex/records-merchant-checkout-20261217`. Active code branch `codex/cloud-merchant-payments-20261217`, [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), commit `4a742b5`. All four CI checks passed for the preceding four-provider connection commit `0b600e5`. New commit: 21 mocked tests passed and syntax checks passed; [remote CI](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50144665010) running at recording.

Admin-only hosted sandbox checkout for Paystack, Flutterwave and Monnify; three fictional purposes (invoice, family and individual wallet deposits); unique requests/references, credential generation binding, durable rate limits, exact verification, isolated reconciliation history and immutable sandbox receipts (migration 127 with RLS and replay constraints). Moniepoint POS connection remains available but checkout needs validated sandbox terminal association and device testing. Sandbox receipts never post to clinical balances or verify settlement. Real processing, signed webhooks, clinical ledger posting, live collection-only permission proof, MFA, reversals/settlement and manual finance fallbacks remain open. Separate test flags/configuration are required; do not enable on Railway until isolated staging pilot approval. No provider calls, credentials, deployments, merges into SaaS or Enterprise changes. Subscription billing unchanged.

Claude: feature branch remains ChatGPT-owned until handover. See [feature documentation](https://github.com/zakatechsoftwares/horama-emr/blob/codex/cloud-merchant-payments-20261217/docs/cloud/MERCHANT_PAYMENTS.md) for exact gates and configuration.

## 17 Dec 2026 — ChatGPT, include Monnify as fourth hospital payment provider

Owner revised the previous decision: retain **Monnify**, alongside Paystack, Flutterwave and Moniepoint POS. This supersedes the earlier exclusion of a separate Monnify patient payment option. [Draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), ChatGPT-owned `codex/cloud-merchant-payments-20261217`, now at `0b600e5`. Sandbox login with hospital-specific API key and secret on fixed sandbox origin; read-only successful test transaction proof, encrypted contract code (association not yet checked until checkout), tenant isolation, disconnect and audit. No shared Zakatech credentials, no live funds or disbursement access. Existing platform subscription Monnify and Enterprise integrations remain unchanged.

All four CI jobs on the previous commit passed. Ten local unit tests and TS/TSX syntax transpilation passed after adding Monnify; new full CI pending. No merge to SaaS, no staging deployment, no real merchant keys or provider calls. All prior live activation, webhook, ledger, manual expense/payroll and security gates remain. Monnify must have provider-enforced disbursements disabled and verified contract association before any live collections. Claude should avoid this active Codex branch until handover.


## 17 Dec 2026 — ChatGPT, tenant-owned hospital payment integration

Records branch `codex/records-merchant-payments-20261217`. Code: [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), `codex/cloud-merchant-payments-20261217` at `e5da914` targeting `saas-platform`. ChatGPT owns this feature branch; Claude should avoid editing it until explicitly handed over. Claude's existing registration work and the completed clinical rehearsal are not repeated.

Owner approved hospital-owned Paystack, Flutterwave (replacing a separate Monnify patient-payment option) and Moniepoint POS. Paystack restricted access preferred. Hospitals retain their accounts; patient payment collection is separate from Zakatech subscription billing. Existing platform subscription Monnify sandbox, pricing and Enterprise branches are unchanged.

Draft implements Cloud-only invoice/family/wallet external payment recording, blocks legacy shared Moniepoint/Monnify patient routes and shared merchant access (including outgoing transfers), and adds admin/proprietor self-service sandbox connection checks, password reconfirmation, encrypted hospital/provider-bound credentials, tenant RLS, audit and disconnect. Six local unit tests passed; syntax/transpilation passed; [CI](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50121799368) pending at recording. No live payments, no staging deployment, no real merchant credentials, no changes to Railway or database.

**Do not merge/activate yet:** complete manual expense/payroll/procurement payout and account-validation fallbacks, review entry points, test SQL and authorization isolation, then implement provider-verified payment intents, signed webhooks, atomic idempotent ledger posting, reconciliation and live permission proof. Enforce collection-only provider access, especially Flutterwave; no unrestricted live merchant keys. Step-up MFA and key rotation required before live activation. Details: [merchant payments plan on code branch](https://github.com/zakatechsoftwares/horama-emr/blob/codex/cloud-merchant-payments-20261217/docs/cloud/MERCHANT_PAYMENTS.md). Keep Cloud text-only. No approval to change production or live Enterprise.

## 17 Dec 2026 — Claude, sign-up email verified end to end

Records branch `claude/records-signup-email`. Owner-run test on staging /apply with the owner's own mailbox (`zakatechsoftware+signup1@…` and `+signup2@…`); the owner typed every code. **PR #85 is now verified end to end.**

- The code email arrived within seconds from noreply@zakatechsoftware.com.ng. No hospital existed until the code was entered.
- A correct code created fictional trial hospital **Maple Grove Fictional Hospital** (`maple-grove-test`). A separate password setup email arrived 3 seconds later.
- A second sign-up using the same hospital name and a different email was verified, but did not create a hospital. It showed "This looks like a hospital already on Zakatech EMR" with a masked owner email and a "This is a different hospital" review button, which was not pressed.
- Single use: the code is deleted after success, and the unit test "only one simultaneous submission succeeds" covers it. Not retried in the browser.
- First attempt: the owner's browser lost connection while submitting the code ("This site can't be reached"). The server logs show the request never reached Railway. The code expired unused, and a new code worked. Customer wording could suggest "Start again" if the page fails to load.
- Logs: `[hospital-signup]` showed code-sent, verified, code-sent, verified, with no mail-failed.

Leftovers: the Maple Grove trial hospital stays on staging as fictional test data. Its unused password setup link expires in 24 hours. Next launch item: commercial acceptance (owner confirms prices, setup fee, trial terms and billing wording).

## 17 Dec 2026 — Claude, PR #85 merged and registration hardening

Records branch `claude/records-pr85`. Took over [PR #85](https://github.com/zakatechsoftwares/horama-emr/pull/85) and merged it into `saas-platform` at d737153 after review and green checks. The cloud-operator deployment succeeded. /apply now requires the eight-digit email code before any trial or lookalike review exists. No CAPTCHA. Staff sign-in unchanged. Cloud stays text-only.

1. **Intermittent HTTP 500 resolved.** [PR #87](https://github.com/zakatechsoftwares/horama-emr/pull/87) merged at 4bde401. The sanitized error category showed Prisma P2028: no pooled connection within the 5-second wait under twelve concurrent tenant transactions. Pools are now 5 (auth), 10 (runtime) and 10 (clinical) connections with a 20-second pool timeout, the transaction wait is 15 seconds, and P2028 returns a retryable 503 instead of 500. Tenant and response assertions unchanged. Isolation then passed three runs in a row.
2. **Refresh tokens hashed on Cloud.** [PR #89](https://github.com/zakatechsoftwares/horama-emr/pull/89) merged at 53b3e2d. Cloud stores a SHA-256 fingerprint of each refresh token. Existing plaintext sessions keep working until they next rotate. Enterprise storage unchanged. Payment links stay plaintext (accepted risk: a link only pays its own amount and the banner reissues the same link).
3. **Proxy boundary confirmed.** [PR #88](https://github.com/zakatechsoftwares/horama-emr/pull/88) merged at 2022a84 adds `PROXY_CHECK=on` to cloud-staging-init. Run on staging (deployment bdbabe80): 41 invalid /apply posts each with a different client-supplied X-Real-IP and X-Forwarded-For gave 40 × 400 then 429 on request 41. Railway replaces the client address, so the per-source limits cannot be dodged by spoofing headers. The job was disarmed afterwards (DB_PASS=disarmed, PROXY_CHECK empty, deploy skipped).

Still open for registration: real delivery of the verification email to an authorized fictional mailbox, with the owner entering the code (needs a browser session). During that test confirm no hospital exists before verification, the code works once, duplicate review and the separate password setup email. Sign-in throttle, sign-up limits and pending codes are still in memory: keep one operator and API replica, and move them to shared storage before scaling. No production change, live payment or Enterprise change.

## 17 Dec 2026 — ChatGPT, Cloud handover to Claude

Records branch `codex/cloud-claude-handoff-20261217`. Claude can take over [PR #85](https://github.com/zakatechsoftwares/horama-emr/pull/85) on `codex/cloud-email-first-20261217` at b7d70d7 targeting `saas-platform`. ChatGPT has stopped editing that branch. **Open, unmerged and not deployed.** Owner chose email verification, rate limiting, duplicate detection and monitoring without CAPTCHA. Keep staff login unchanged. Read ROADMAP.md and LAUNCH_READINESS.md. Do not repeat the Cedar Vale role walkthrough or change Enterprise.

1. Recheck [CI](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50056552523). Web, access and empty bootstrap passed. Isolation was still running at handover. The previous intermittent HTTP 500 in cloud/tests/staging-http.cjs:35 remains unresolved. Review failures before merging.
2. Railway staging cloud-operator now has RESEND_API_KEY and CLOUD_INVITE_FROM references to cloud-horama-api with redeployment skipped. No secret values copied. Seven local registration tests and simulated checkout passed. The operator Docker build runs the registration tests. No real verification email sent.
3. After review and green checks, merge to saas-platform, verify cloud-operator deployment and /apply, then check delivery with an authorized fictional mailbox. Confirm no hospital exists before verification, single-use codes, duplicate review and the separate password setup message. Update shared records. No live billing or production approval.

Proposed behavior in the open branch only, pending deployment:

New self-service hospital applications on /apply must verify an eight-digit email code before the existing sign-up procedure can provision a trial or queue a lookalike review. The code lasts 10 minutes with five guesses and is consumed once. The stored application also controls follow-up review requests. The password setup link is still a separate message. Existing staff sign-in, payments and Enterprise are unchanged.

Staging defaults per operator process are 10 code requests per source address per hour, 3 per normalized email per hour with a 60-second cooldown, 60 outbound codes per hour overall and 40 submissions per source per 10 minutes. Railway X-Real-IP supplies the address. Missing or invalid addresses share a fallback bucket. No CAPTCHA. Keep one replica while counters and pending codes are in memory. A restart clears both. Before production confirm the edge overwrites client-supplied addresses, move limits and challenges to shared storage if scaling, and check real mailbox delivery with an authorized test recipient.

Filter operator logs by [hospital-signup] for code-sent, verified, limited, invalid, incorrect, review-requested and mail-failed. Compare counts during onboarding. Investigate persistent mail-failed events and rising limited counts before adjusting thresholds. The events omit codes, addresses and form data. No automatic alert was enabled.

## 17 Dec 2026 — ChatGPT, commercial launch review

Records branch `codex/cloud-launch-review-20261217`. See [launch readiness](LAUNCH_READINESS.md). [PR #83](https://github.com/zakatechsoftwares/horama-emr/pull/83) from `codex/cloud-registration-routing-20261217` merged into `saas-platform` at ce9fe0f. Reception follows the saved visit status for cashier and triage messages. Only the zero-price Self-service sign-up placeholder is relabelled in the registration selector. The catalogue and prices remain unchanged. Both local registration tests passed. Local monthly checkout with simulated provider responses covered expired links, redirects, underpayment, exact payment and repeat visits. No provider was contacted for this test.

All four [CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50053381168) passed after rerunning isolation. Investigate the intermittent HTTP 500 at cloud/tests/staging-http.cjs line 35 before production. One of twelve concurrent clinical reads in the isolated two-hospital portal rehearsal returned a generic error. This also occurred on PR #67. Capture a sanitized server error category in the disposable rehearsal and repeat the same load without weakening tenant or response assertions. Root cause unresolved.

Railway cloud-horama-web f72ec08f succeeded on staging. Browser verification of the corrected registration wording remains open. No additional fictional patient was registered.

Pause Cedar Vale role switching. Do not repeat completed clinical checks. No patient change, real charge, production configuration or Enterprise deployment.

## 17 Dec 2026 — ChatGPT, Cedar Vale cash receipt verification

Records branch `codex/cedar-cash-receipt-20261217`. Cloud staging CSH-001 recorded the authorized ₦100 simulated cash payment once on Zara Fictional’s INV-2026-000006 for one simulation-only tablet. Receipt REC-2026-000004 and invoice fully paid confirmed. Inpatient list rechecked. Zara G1 ₦15,100 billed/paid and ₦0 due. Bisi P1 ₦11,100 billed, ₦0 cash paid and ₦0 due after HMO approvals. Next PHA-001 verify both orders and dispense only outstanding simulation quantities. Recheck any recalculated ward fees at discharge. No deployment, real payment, medication administration or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale medication review

Records branch `codex/cedar-billing-confirmed-20261217`. REC-001 reopened Bisi Fictional’s cleared invoice INV-2026-000005. Both the ₦100 simulated placebo and ₦1,000 ward round are APPROVED under PILOT-SIM-000005. Invoice shows PAID, no external messages. No repeat review needed. Zara’s simulated ₦100 cash payment is owner-approved, awaiting CSH-001 sign-in. Verify the invoice before payment and check both inpatient balances before dispensing. No deployment, real payment, medication administration or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale medication review

Records branch `codex/cedar-medication-review-20261217`. Owner approved fictional HMO review of Bisi INV-2026-000005 (₦100 placebo and ₦1,000 ward round) and simulated ₦100 cash for Zara. REC-001 selected both lines and entered PILOT-SIM-000005. Submitted once, browser timed out at confirmation. Result unverified. Check HMO Desk before any retry. Zara’s cash payment remains outstanding. No active CSH-001 session found. No code change, deployment, payment, medication administration or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale P1 and doctor list

Records branch `codex/cedar-p1-20261217`. Cedar Vale Cloud staging NRS-001 assigned Bisi Fictional to Pilot Postnatal Ward P1. Verified G2 available without moving Zara from G1, two active admissions and zero awaiting beds. Bisi retained the same admission ID and 16 Dec admission date, nursing observations, ward plan and one simulation-only placebo order awaiting pharmacy. Do not repeat the transfer or prescription. PHA-001 verified both prescriptions at 0/1 and 4 tablets in stock. Bisi’s ₦100 pharmacy item locked pending HMO authorization. Zara’s ₦100 unpaid invoice triggered a debt warning despite enabled dispense buttons. Neither dispensed. PR #78 from codex/cedar-doctor-bed-queue-20261217 merged into saas-platform 71f642f. Railway cloud-horama-web 84e7b946 SUCCESS. Active and awaiting-bed admissions now listed separately by count on the doctor inpatient page. The separate portal retains its active-only view. Updated reference and adaptation after initial build failure. All four checks passed. Verify waiting row during next transfer. Next confirm permission for both simulated billing actions, verify Bisi’s medication at REC-001 and Zara’s bill at CSH-001 before dispensing. No payment, medication administration or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale transfer

Records branch `codex/cedar-transfer-20261217`. Cloud staging DOC-001 transferred Bisi Fictional from G2 to Pilot Postnatal Ward. Reopened same admission via browser history and verified original date, one ward note, one simulation-only prescription awaiting pharmacy, and ₦0 displayed. Doctor list filters ACTIVE only so Bisi disappeared during PENDING_BED_ASSIGNMENT. Verify return after assignment. Do not repeat the transfer or prescription. Latest active session still DOC-001 with only Zara G1 on My Inpatients. Next sign in as NRS-001, check current bed before assigning P1 and verify G2 released. No code change, deployment, payment, medication administration or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale postnatal ward

Records branch `codex/cedar-postnatal-ward-20261217`. Cloud staging fresh administrator session created Pilot Postnatal Ward and verified bed P1 available using the existing Pilot General Ward Admission tariff of ₦15,000/night. Bisi still in G2 and Zara in G1. Old doctor tab redirected to admin on navigation. Sign in as DOC-001 to transfer Bisi to Pilot Postnatal Ward, then NRS-001 to assign P1. Verify original admission, notes, medication and charges are preserved. Do not duplicate the ward or orders. No code change, deployment, payment, external communication or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale ward rounds

Records branch `codex/cedar-rounds-verified-20261217`. Cedar Vale staging DOC-001 verified post-delivery folder access for Bisi G2 and inpatient access for Zara G1. Each now has exactly one CV-WR progress note and one simulated CV-SIM-01 tablet STAT. Both MARs showed Awaiting pharmacy and Not given yet after reopening. Do not repeat orders. Bisi showed ₦0, Zara ₦100 due. The invoice service suppresses consultation charges within 72 hours of a prior qualifying line. Zara had a recent consultation. Verify invoice lines before clearance. No billing policy change. Bisi's transfer selector offered no destination. Admin needs to configure a second fictional ward and bed. Then test transfer, nurse bed assignment, medication clearance, dispensing, discharge and history. No payment, administration, transfer or discharge performed. The existing admin tab returned Insufficient permissions when creating Pilot Postnatal Ward P1 with the existing ₦15,000 nightly rate. Only Pilot General Ward exists. Sign in freshly as pilot administrator. PR #74 from codex/cedar-ward-refresh-20261217 merged into saas-platform e95b9ae, four checks passed. Railway cloud-horama-web 99d1d917 SUCCESS. Refresh medication chart and balance after submission and resolve service name for past notes. Verify immediate refresh on next legitimate test note, not by duplicating these orders.

## 17 Dec 2026 — ChatGPT, Cedar Vale pharmacy verification

Records branch `codex/cedar-stock-verified-20261217`. Cloud staging PHA-001 verified one active formulary item, Pilot placebo - simulation only (CV-SIM-01), ₦100 per unit, 4 in shop and 5 in store. No active stock alerts. No stock changes or dispensing. Next DOC-001 to check ward rounds for Zara G1 and Bisi G2 using CV-WR and the simulation item only. Recheck balances after charges and before discharge. No code change, deployment, payment, external communication or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale cashier verification

Records branch `codex/cedar-cashier-verified-20261217`. Cloud staging CSH-001 verified Bisi Fictional in G2. Total billed ₦10,000, total paid ₦0, cumulative balance ₦0. Exactly one invoice INV-2026-000004, balance due ₦0, Cleared for Ward. HMO approval confirmed earlier. Cashier type shows Ward Round for this delivery invoice. Investigate display classification separately. Zara G1 showed ₦15,000 billed and paid, zero balance. Next check pharmacy stock as PHA-001 before ward prescriptions, transfer and repeat clearance before discharge. No code change, deployment, payment, external communication or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale HMO review

Records branch `codex/cedar-hmo-verified-20261217`. Cloud staging REC-001 confirmed one cleared invoice and zero pending. Bisi Fictional INV-2026-000004 reopened with encounter link intact, one ₦10,000 delivery line APPROVED under PILOT-SIM-000004, invoice PAID. Do not resubmit. CSH-001 must still verify the inpatient summary counts that charge once and shows ₦0 patient responsibility for it before discharge testing. No code change, deployment, manual payment, external communication or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale HMO review

Records branch `codex/cedar-hmo-review-20261217`. Owner approved simulation only. REC-001 selected Approve for Bisi Fictional INV-2026-000004, one linked ₦10,000 delivery, entered PILOT-SIM-000004 and attempted submission once. Browser timed out during confirmation. Result unknown. Check the existing prompt and HMO Desk status before any retry. Verify CSH-001 sees one covered charge with zero patient liability before discharge testing. No code change, deployment, payment, external communication or discharge.

## 17 Dec 2026 — ChatGPT, Cedar Vale delivery invoice repair verified

Cloud staging [PR #67](https://github.com/zakatechsoftwares/horama-emr/pull/67) merged from `codex/cloud-delivery-invoices-20261217` into `saas-platform` at 1ab762e. Railway cloud-horama-api 2d7dab0c and cloud-horama-web 76ff7109 deployed. Shared records branch `codex/cedar-link-verified-20261217`. No Enterprise, sample or schema changes.

REC-001 linked Bisi Fictional’s INV-2026-000004 to the matching 16 Dec 23:22:44 delivery in Pilot General Ward G2. Reopened from HMO Desk and confirmed the encounter link persisted with one ₦10,000 delivery line, DRAFT and PENDING. No new deployment or code change this step. Use the sidebar HMO Desk and Review link in the signed-in tab. Next verify simulated HMO coverage and cashier totals before discharge.

All four checks passed after rerunning isolation. Intermittent HTTP 500 in the 12-request staging portal rehearsal at cloud/tests/staging-http.cjs line 35 remains unexplained. Local synthetic summary check covered pending, authorized, duplicate encounter and separate ward fee cases.

## 17 Dec 2026 — ChatGPT, delivery billing and admission linkage

Cloud staging [PR #67](https://github.com/zakatechsoftwares/horama-emr/pull/67) merged from `codex/cloud-delivery-invoices-20261217` into `saas-platform` at 1ab762e. Railway cloud-horama-api 2d7dab0c and cloud-horama-web 76ff7109 deployed. Shared records branch `codex/cedar-billing-fix-docs-20261217`. No Enterprise, sample or schema changes.

Bisi Fictional INV-2026-000004 is still unlinked. REC-001 session expired during deployment. Sign in again, inspect the invoice review page and confirm a single matching delivery in Pilot General Ward G2 before linking. Verify persistence and unchanged ₦10,000 pending amount. Do not discharge yet.

All four checks passed after rerunning isolation. Intermittent HTTP 500 in the 12-request staging portal rehearsal at cloud/tests/staging-http.cjs line 35 remains unexplained. Local synthetic summary check covered pending, authorized, duplicate encounter and separate ward fee cases.

## 17 Dec 2026 — ChatGPT, Cedar Vale HMO invoice verification

Records branch `codex/cedar-delivery-hmo-20261217`. REC-001 verified one pending delivery invoice INV-2026-000004 for Bisi Fictional in G2. One Pilot spontaneous vaginal delivery line, quantity 1, ₦10,000, Fictional Pilot HMO. No cleared duplicate seen. No authorization, payment, communications, clinical edits, deployment or production changes.

## 17 Dec 2026 — ChatGPT, Cedar Vale ward review service

Cloud staging only. Ada Fictional created CV-WR, Pilot inpatient ward round, CONSULTATION, simulated ₦1,000. Verified one active item after reload. Existing outpatient and delivery prices unchanged. No invoice, clinical entry, stock change, deployment or production access. Records branch `codex/cedar-ward-review-20261217`.

## 17 Dec 2026 — ChatGPT, Cedar Vale postnatal bed and handover

Cloud staging only, records branch `codex/cedar-postnatal-g2-20261217`. NRS-001 assigned Bisi Fictional (EMR-2026-000002) to Pilot General Ward G2 on the existing postnatal admission. Zara remains in G1. Two active stays, none awaiting beds. No code, deployment, billing or production changes.

## 16 Dec 2026 — ChatGPT, Cedar Vale delivery and pending nursing bed

Cloud staging only. [PR #62](https://github.com/zakatechsoftwares/horama-emr/pull/62) from `codex/cedar-cloud-bed-20261216` merged into `saas-platform` at 6d48f21. Four checks passed. Railway cloud-horama-api 6fad0cd7 successful. New bedless Cloud labour admissions now await nursing allocation. The original admissions_check constraint remains intact. No schema change or Enterprise release. Records branch `codex/cedar-delivery-checkpoint-20261216`.

DOC-001 verified Zara Fictional’s G1 observations and empty MAR. Only outpatient review available, no inpatient review or prescription submitted. Bisi Fictional EMR-2026-000002 was still ACTIVE after the initial 400. After the fix one simulated SVD with episiotomy and CV-SVD ₦10,000 was saved. Verified DELIVERED, Mother’s folder, newborn assessment link and Awaiting nursing bed assignment. Do not repeat delivery, registration or billing.

## 16 Dec 2026 — ChatGPT, Cedar Vale pilot delivery service

Verified Ada Fictional as administrator on cedar-vale-pilot-02. Created CV-SVD, Pilot spontaneous vaginal delivery, LABOUR, ₦10,000 simulated test price. Verified Active. No delivery, invoice or payment submitted. Staging catalogue only. No code, deployment or production changes. Records branch `codex/cedar-labour-service-20261216`.

## 16 Dec 2026 — ChatGPT, Cedar Vale nursing observations

Staging only. NRS-001 saved one inpatient observation for Zara Fictional in G1 and verified the doctor’s plan. MAR has no active prescriptions. Saved one observation on Bisi Fictional’s existing labour guide, confirmed after reload. No delivery, bill, service change or production access. Records branch `codex/cedar-nursing-observations-20261216`. No deployment.

## 16 Dec 2026 — ChatGPT, approved maternity rollout

This supersedes the sample-only hold. Owner approved deployment and explicitly excluded fingerprinting from Cloud. Both releases include the sample #57 discharge filter and history work.

- [#54](https://github.com/zakatechsoftwares/horama-emr/pull/54) from `codex/horama-postnatal-consent-20261216` to `client-horama`, `2b3defd`. reasonable-forgiveness f11e0a25 and horama-emr 17107483 successful on Railway.
- [#53](https://github.com/zakatechsoftwares/horama-emr/pull/53) from `codex/cloud-postnatal-20261216` to `saas-platform`, `3291aaa`. cloud-horama-api 8a3ec6ba and cloud-horama-web 383e40f5 successful on Railway.

Cloud staging uses text-only consent. No scanner integration, SDK or fingerprint key was added to Cloud. Horama Enterprise production has the integration with DigitalPersona OFF at the owner’s request pending device testing. Sample simulation remains sample-only. Documentation branch `codex/maternity-rollout-docs-20261216`.

Railway projects practical-laughter (live Horama) and zakatech-emr-staging (Cloud staging). Previous branch revisions 092ee81 and 2eba4bf respectively. No database migration or seed. The backend-only CONSENT_FINGERPRINT_KEY was provisioned for horama-emr. Preserve it securely across deploys and backups. Do not replace it without a recovery and rotation plan. NEXT_PUBLIC_DIGITALPERSONA remains off. Enabling later requires an approved Enterprise web rebuild after hardware validation.

## 16 Dec 2026 — ChatGPT, postnatal discharge and maternal history

[PR #57](https://github.com/zakatechsoftwares/horama-emr/pull/57) from `codex/sample-maternity-history-20261216` merged to `sample` at `c3ce9a8`. Railway sample only. Records branch `codex/sample-maternity-history-docs-20261216`. Live Horama and Cloud remain on hold. PRs #53 and #54 do not include these follow-up changes. Port the history and queue updates separately before either rollout.

Both sample-emr services reported SUCCESS for c3ce9a8. Backend cff4d288 and frontend 793049dc. Prior sample revision f2ed36f. No schema, seed, credential or service configuration changes. Sample clinical and SDK checks passed.

## 16 Dec 2026 — ChatGPT, sample-first postnatal and consent testing

Owner wants to test Sample Specialist Hospital first. [#55](https://github.com/zakatechsoftwares/horama-emr/pull/55) from `codex/sample-postnatal-reader-20261216` merged into `sample` at `f2ed36f`. Railway reported SUCCESS for sample-emr-backend b5136fba and sample-emr-frontend 37b86427, both on this revision. Verified the public Sample Specialist Hospital login page. No authenticated walkthrough yet.

Held for owner review. [#53](https://github.com/zakatechsoftwares/horama-emr/pull/53) on `codex/cloud-postnatal-20261216` targets `saas-platform` with text-only Cloud consent. All four checks passed after rerunning isolation. Initial concurrent clinical portal test returned HTTP 500 once. Investigate if repeated. [#54](https://github.com/zakatechsoftwares/horama-emr/pull/54) on `codex/horama-postnatal-consent-20261216` targets live `client-horama`. Both Enterprise checks passed. No live hospital, Cloud or Cedar Vale records changed. Documentation branch `codex/postnatal-consent-docs-20261216`.

Railway sample-emr deploys both services from sample. Previous revision `1b36248`. No reset, migration, seeding or Railway secret changes. Keep Enterprise capture disabled pending operator approval, hardware testing, key custody and retention review. Enterprise requires backend CONSENT_FINGERPRINT_KEY (32 random bytes encoded as base64, securely backed up) for new fingerprint records including Mantra. Pass NEXT_PUBLIC_DIGITALPERSONA=on during web build for HID, including Docker build argument wiring where needed. HID driver and local Windows agent required. Keep keys out of Git and browser builds.

## 16 Dec 2026 — ChatGPT, Cedar Vale bed assignment and labour guide checkpoint

Confirmed Cedar Vale nurse NRS-001. Assigned Zara Fictional (EMR-2026-000001) to G1 in Pilot General Ward. Admissions queue empty afterwards. Ward board showed G1 occupied by Zara, G2–G4 available. Do not assign again. Selecting the occupied bed did not open a chart in this session. Ward observations still pending.
Bisi Fictional (EMR-2026-000002) appeared once on Labour Ward with no observations. Opened her guide. The browser connection timed out while opening Add Observation. No values entered or submitted. Check existing entries before resuming with NRS-001. Never create a duplicate labour record.
Records branch `codex/cedar-ward-g1-20261216`. Staging data only. No code, deployment or production changes.

## 16 Dec 2026 — ChatGPT, Cedar Vale cashier and admission verified

CSH-001 recorded two simulated CASH receipts for Zara Fictional (EMR-2026-000001). INV-2026-000003 Pilot General Ward admission ₦15,000 → REC-2026-000002. INV-2026-000002 general medical report ₦5,000 → REC-2026-000003. Both marked fully paid, zero balance. Do not repeat. No bank or subscription payment. Earlier consultation within 72 hours explains the omitted repeat consultation charge under invoiceService.ts.
Inpatient Bills confirmed Zara active in Pilot General Ward with no bed and no debt. Next NRS-001 assigns an available bed and records fictional ward observations, then labour observations for Bisi. Theatre still requires a paid or cleared surgical procedure order.
Records branch `codex/cedar-cashier-20261216`. Staging data only. No code, deployment or production changes.

## 16 Dec 2026 — ChatGPT, Cedar Vale doctor, ANC and labour checkpoint

DOC-001 submitted Zara Fictional’s new consultation with the ₦2,000 pilot fee and ₦15,000 Pilot General Ward admission request. The queue dropped from two to one. No active admission yet. Confirm the invoice at CSH-001 before NRS-001 assigns a bed. Also check the outstanding MR/2026/1693. Do not repeat the consultation.
Bisi Fictional (EMR-2026-000002) booked ANC/2026/0001 with pay-as-you-go and synthetic LMP 20 March 2026. EDD 25 December 2026 appeared on reload. Verified the saved fictional primary assessment, linked triage and active labour record (0+0, no observations yet). Nurse to enter labour observations. Do not repeat booking.
Theatre listing empty. Booking requires a paid or cleared surgical procedure order from the previous seven days. Confirm a procedure exists in the Cedar Vale catalogue before ordering. No case or payment recorded in this pass.
Records branch `codex/cedar-doctor-pilot-20261216`. Staging data only. No code, deployment or production changes.

## 16 Dec 2026 — ChatGPT, Cedar Vale nurse triage completed

Resumed from Claude’s handover in cedar-vale-pilot-02 as NRS-001. Entered fictional observations on the two existing visits. Verified 0 pending, 2 recorded and both Zara Fictional (EMR-2026-000001) and Bisi Fictional (EMR-2026-000002) WAITING DOCTOR with Dr Dayo Pilot (DOC-001). Do not register, check in or triage again. Next sign in as DOC-001 for Zara’s inpatient consultation and admission to Pilot General Ward, then Bisi’s ANC booking in Maternity Clinic. The owner enters passwords. Remaining work and findings in Claude’s entry below still apply.
Records branch `codex/cedar-triage-20261216`. Staging data only. No code, deployment or production changes.

## 16 Dec 2026, 06:30 — Claude takes over all three readiness phases

Code on `saas-platform` (PRs #41, #43, #44 merged; head `b44dbe4`; all CI green, all staging services
deployed). Records on `claude/handover-1216` → main. ChatGPT's branches released; no changes to
client-horama, Enterprise databases or Enterprise services. Staging helper left `DB_PASS=disarmed`.

**Staging changes today:** migration 125 installed; init image now has PostgreSQL 18 client tools and
two new one-off modes, `RESTORE_DRILL=on` and `LOAD_TEST=on` (leave both empty); Observability dashboard
added; API sign-in throttle and 5 MB body limit live; web security headers live.

**Phase 3 — release readiness (done except owner decisions below)**
- **PR #41 fixed and merged.** The isolation failure at line 614 was PostgreSQL printing three restored
  policy conditions in an equivalent form (nested ORs flattened in two theatre policies; a cast on the
  newborn outcome list applied per item). `cloud/tests/restore-drill.sh` now compares rows, policy
  names/roles/commands/modes and row-security flags exactly, and conditions with brackets and casts
  removed; a changed value or reversed operator is still detected. 1600/1600 concurrent reads passed.
- **Actual staging backup restored in isolation** (`staging-qa/restore-drill.cjs`, init `RESTORE_DRILL=on`):
  pg_dump of `zakatech_cloud_staging` 2.6 MB in 1.1 s, restored in 38 s into a separate throwaway database
  `zakatech_restore_drill`; 205 tables (4,090 rows), 819 policies and 205 row-security flags identical;
  each of 6 active hospitals sees only its own staff/patients in the copy; copy dropped. Railway volume
  backups: daily/weekly/monthly schedules, latest daily 15 Dec 17:13 UTC.
- **Load on the real staging API** (`staging-qa/load-test.cjs`, init `LOAD_TEST=on`): throwaway fictional
  doctor (random password generated in the job, never stored; account switched off afterwards), 20
  concurrent staff for 60 s → 3,157 requests, p50 25 ms, p95 50 ms, p99 79 ms, max 402 ms, all HTTP 200.
- **Security review (internal, by Claude — an independent external review is still required before
  production).** Database: no SECURITY DEFINER function without a fixed search_path, none executable by
  PUBLIC, every cloud_core/cloud_emr table forces row-level security, no role can bypass it. Monnify
  webhook verifies its HMAC before parsing; payments are always re-checked with Monnify. Fixed in PR #44
  (Cloud only, Enterprise unchanged): **sign-in throttle** (5 wrong passwords → that account paused 15 min;
  100 across a hospital → hospital sign-in paused 5 min; `cloud/tests/login-throttle.mjs`), **request body
  limit 5 MB** (was 50 MB), **web security headers** (no framing by other sites, nosniff, referrer policy,
  HSTS). Open findings: public sign-up `/apply` has only a global 30/hour limit — add a CAPTCHA (e.g.
  Turnstile) and per-address limit before production; pay tokens and refresh tokens are stored unhashed;
  operator sessions and the sign-in throttle are in memory (single replica only).
- **Monitoring:** Railway Observability dashboard for staging (5xx by service, response time, error log
  lines, CPU, memory, database volume). Railway alerts attach only to metric panels added in Railway's
  dashboard, not to these query panels — set alerts there for production.
- **Per-hospital export:** the administrator's export (ADMINISTRATIVE_V1, migration 124) excludes clinical
  records. A full clinical export needs an owner decision on format and how it is delivered, given Cloud
  stores no files.

**Phase 2 — subscriptions and review ownership**
- **Human review gap closed** (migration 125, `staging-qa/125_horama_stewardship.sql`, installed): an
  overview+billing operator can take responsibility for a self-service hospital once, with a reason
  (audited; operator console "Take responsibility for a self-service hospital"). Owner-only actions
  (offboarding acknowledgement, receipts, invoices) then work for it.
- Migrations 121, 122, 125 now covered by CI (`cloud/tests/horama-self-service.sh`, last isolation step).
- Still to do with the owner present: Cedar Vale's final-seven-days notice, setup-fee checkout,
  activation, renewal and expiry in the Monnify sandbox; uploads refused and printing in the browser.

**Phase 1 — Cedar Vale clinical pilot:** waiting for the owner to sign in as Cedar Vale's administrator
(Claude does not type passwords). Then: missing accountant/proprietor staff, ward, admission → discharge,
maternity/ANC, labour, theatre and anaesthesia, HMO claims, accounts, payroll, proprietor views,
certificates — fictional data only.

## 16 Dec 2026 — ChatGPT handover to Claude

Records branch `codex/claude-handover-20261216` on main. No infrastructure changes during handover. All six staging services reported success. Latest listed database backup was before-cloud-plan-123-20261215, predating the Cedar Vale visit. Verify the next backup and recovery point. Keep legacy dependencies and Enterprise services intact.

[PR #41](https://github.com/zakatechsoftwares/horama-emr/pull/41) remains open on `codex/cloud-restore-pilot-20261216` at 8159bf6 against `saas-platform` (e2a2c5e). Three checks passed. [Isolation job](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49721071072/job/153164508115) failed in cloud/tests/restore-drill.sh. Dump and restore finished in 2 seconds, then cmp found a difference at byte 90663, line 614. Cause unknown. Identify the table or policy with a redacted diff and verify equivalence before merging. The 16-client, 1,600-transaction read test did not run. No staging deployment or Railway restore occurred.

## 16 Dec 2026 — ChatGPT, Cedar Vale outpatient pilot

Records branch `codex/cedar-outpatient-pilot-20261216` targets main. Staging data only on cedar-vale-pilot-02. No app deployment, schema change, production access or real payment.
Owner confirmed administrator sign-in. Seven users total including six new fictional staff. Verified sign-in for REC-001, NRS-001, DOC-001, CSH-001, LBS-001 and PHA-001. Test passwords are temporary and not recorded. An administrator can reset them in Staff Users.
Do not repeat the visit. EMR-2026-000001 registered with the existing zero-fee service. Triage reached the doctor and the saved consultation resumed. INV-2026-000001 included CV-OPD ₦2,000, CV-FBC ₦3,000 and CV-SIM-01 ₦100. Simulated CASH receipt REC-2026-000001 cleared ₦5,100, balance zero. Lab sent a text-only fictional result visible to the doctor. Pharmacy dispensed one simulated unit from SIM-DEC-26. Store 5, shop 4.
Administrator Subscription showed no current plan and Demo ₦1,200 next. No checkout visible during early trial. accessPolicy.ts suppresses the notice until the final seven days. Verify sandbox setup checkout, activation and renewal when eligible. Never use clinical receipts as subscription evidence. Keep emr-frontend pending legacy links, enrollment and four configuration dependencies. No separate departments configured.

## 15 Dec 2026 — ChatGPT, Cedar Vale registration and administrator link repair

Cedar Vale Fictional Clinic (cedar-vale-pilot-02) auto-provisioned on a 14-day demo trial. Do not register again. Owner approved test aliases. Gmail delivered the initial administrator email but the hospital code was blank and the page picked up the previous hospital. No password submitted there.
[PR #38](https://github.com/zakatechsoftwares/horama-emr/pull/38) from `codex/cloud-pilot-invitation-20261215` merged into saas-platform as e2a2c5e. The sender includes the code in JSON, the API accepts the header fallback and links with a token ignore remembered hospitals. [Four checks passed](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49655072452). All staging services reported success.
Requested a replacement via Cedar Vale’s own login page. Confirmed Gmail delivery, correct hospital in link and return address. Original link superseded. Await owner password setup and sign-in, then use Staff Users (no staff invitations), test a fictional patient and sandbox checkout. No payment made. Retain emr-frontend.
Records branch `codex/cedar-pilot-records-20261215`.

## 15 Dec 2026 — ChatGPT, direct login and pilot checks

[PR #36](https://github.com/zakatechsoftwares/horama-emr/pull/36) merged from `codex/cloud-pilot-checks-20261215` into saas-platform as 8321a89. Records branch `codex/cloud-pilot-records-20261215`.
Owner confirmed direct Google login. Railway recorded successful callback, MFA and dashboard access. Operator home now links to /google, verified in Chrome. Self-service hospital links now use cloud-horama-web directly. Both changed deployments succeeded.
[All four CI jobs passed](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49628403429), including reciprocal staff and patient isolation, single-use setup links and simulated grace, expiry and renewal in disposable PostgreSQL.
No new registration or payment submitted at this checkpoint. Await approved pilot mailbox before registering cedar-vale-pilot-02. Check for an existing registration before submitting. Verify inbox delivery, admin and staff activation, clinical workflow and sandbox checkout in staging.
Retain emr-frontend for four configuration references, fallback, old bookmarks and pending legacy invitation verification.

## 15 Dec 2026 — ChatGPT, operator Google callback repair

[PR #34](https://github.com/zakatechsoftwares/horama-emr/pull/34) merged from `codex/operator-google-recovery-20261215` to saas-platform as d4ec413. Records branch `codex/operator-google-records-20261215`.
Three HTTP 403 callbacks matched PostgreSQL "Wrong exchange service". The operator now uses the original tenant authentication role for the initial Google exchange. Operator eligibility and MFA remain required.
Railway cloud-operator now also references CLOUD_AUTH_DATABASE_URL from emr-frontend. Keep that service and all four references in place. No database changes.
All four [checks](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49625722694) passed. Both web deployments succeeded. Verified /google displays the direct button and original portal fallback. Owner sign-in through MFA and invitation redemption still need verification.

## 15 Dec 2026 — ChatGPT, Google sign-in preview

[PR #31](https://github.com/zakatechsoftwares/horama-emr/pull/31) (1ab15af) on saas-platform. Google staging OAuth client now includes `https://cloud-operator-staging.up.railway.app/api/auth/callback/google` alongside the original callback. Railway cloud-operator references GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and CLOUD_BRIDGE_ISSUER from emr-frontend. Keep this service running until those dependencies and old links have been migrated. No database or helper changes.
The initial form failed its origin check in Chrome. [PR #32](https://github.com/zakatechsoftwares/horama-emr/pull/32) on `codex/cloud-google-form-20261215` restored same-origin referrers (6c193c7, [four checks passed](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49616488171)). Railway reports all six services successful. The new form reached the Google account chooser. The invitation form and original /platform loaded. Google callback completion, MFA, dashboard access and invitation redemption remain unverified.
For fallback use the existing /platform route on emr-frontend. To disable the preview remove only the three added operator references and redeploy the operator.

## Administration, 15 Dec 2026

[PR #29](https://github.com/zakatechsoftwares/horama-emr/pull/29), a4849a0, migration 124 installed by cloud-staging-init. DB_PASS disarmed again.
All six staging services deployed successfully. The public demo sign-in page loaded. Linked administrator and operator browser checks remain pending.
The operator dashboard uses the existing protected operator origin. Its Google sign-in still calls
zakatech-hms.up.railway.app/platform and /platform/verify. Preserve that service and old enrollment
links until a replacement OAuth callback and authenticator flow have been tested.
The last manual backup predates migrations 123 and 124. Retain the migration files for recovery.

## Cloud workspace, 15 Dec 2026

[PR #27](https://github.com/zakatechsoftwares/horama-emr/pull/27) on `codex/cloud-text-only-20261215`. Merged at `6724040` and deployed on staging. All four [CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49606280096) passed.
Migration 123 adds the linked-administrator plan function and policies. The staging helper
supports CLOUD_PLAN_MIGRATION=123 alone, without replaying sign-up or payment fixtures.
Backup before-cloud-plan-123-20261215 completed. Migration verified and DB_PASS disarmed again. Keep emr-frontend, existing objects and buckets
intact. Verify /register-hospital, administrator Settings, plan changes and existing payment links.

## Phase 3 staging state — 15 Dec 2026

Six successful deployments at review. The five app services track `saas-platform`.
Claude reports migration 120 plus staging-only migrations 121 and 122 applied. See HANDOVER.md
for the sandbox walkthrough and init precautions. Subscription enforcement allows viewing and
printing when unpaid and blocks suspended hospitals. Keep live charges disabled.
[PR #25](https://github.com/zakatechsoftwares/horama-emr/pull/25) on `codex/renewal-dates-20261215` only changes notice text and tests.
No Railway changes or configuration updates in this review.

## Railway project `zakatech-emr-staging` (Cloud staging)

Project `352c0475-0844-49d9-8e2f-a7130cfa86c5`, environment `staging` `8191156f-0889-4eac-b9ef-3872603d7832`.

| Service | ID | Source | Address | Responsibility | Status |
| --- | --- | --- | --- | --- | --- |
| cloud-horama-web | `fe7d86b5…` | `saas-platform`, `Dockerfile.cloud-web`; watches `packages/emr-web`, `packages/shared` | cloud-horama-web-staging.up.railway.app | client-horama screens, Cloud build | Keep |
| cloud-horama-api | `d1815de7…` | `saas-platform`, `Dockerfile.cloud-api`; watches `packages/emr-backend`, `packages/shared` | cloud-horama-api-staging.up.railway.app | client-horama server, Cloud mode | Keep |
| Postgres-N8Lf | `ea548e25…` | Railway Postgres 18 | private | Cloud database `zakatech_cloud_staging` | Keep |
| cloud-operator | `fa80935d…` | `saas-platform`, `Dockerfile.operator`; watches `cloud/server`, `cloud/prisma`, `cloud/platform-dashboard` | cloud-operator-staging.up.railway.app | Operator console, provisioning, Monnify sandbox | Keep |
| emr-frontend | `fc7566b4…` | `saas-platform`, `Dockerfile.cloud`; watches `cloud/auth-web`, `cloud/server`, `cloud/prisma`, `packages/emr-web` | zakatech-hms.up.railway.app | Legacy admin portal, platform overview, exports and offboarding. Clinical paths redirect (307) to cloud-horama-web | Keep until those pages move |
| cloud-staging-init | `ca5f64e6…` | `saas-platform`, `Dockerfile.demo`; watches `staging-qa`, `Dockerfile.demo` | none | One-off set-up job; runs only when `DB_PASS` is armed, then set back to `disarmed` | Keep (could become a one-off task) |

Key Cloud server settings (names only): `CLOUD_TENANT_MODE`, `DATABASE_URL` (login role
`zak_staging_horama`), `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGIN`, `CLOUD_WEB_URL`,
`RESEND_API_KEY`, `CLOUD_INVITE_FROM` (`Zakatech EMR <noreply@zakatechsoftware.com.ng>`),
`CLOUD_SETUP_LINK_LOG` (`off`), `CLOUD_TRIAL_DAYS` (`14`), `CLOUD_SUBSCRIPTION_MODE` (`enforce`),
`CLOUD_SANDBOX_ACCESS` (`on`), optional `CLOUD_PAY_ORIGIN` (defaults to the operator address). Web: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`.
Operator: `MONNIFY_SANDBOX_API_KEY`, `MONNIFY_SANDBOX_SECRET_KEY`, `MONNIFY_SANDBOX_CONTRACT_CODE` (test keys only),
`CLOUD_SANDBOX_RECONCILIATION` (`on`), optional `HORAMA_API_ORIGIN` (defaults to the cloud-horama-api address).
Init job: `DB_PASS` (`disarmed` except while running), `ACCESS_TEST` (demo hospital), `SELF_PAY_TEST` /
`SELF_PAY_AGE` (self-service payment test; leave empty). Migrations 117–122 are installed on staging.
`CLOUD_TRIAL_DAYS` must match `horama_billing_settings.trial_days` (both 14).

## Railway project `practical-laughter` (Horama Enterprise — PRODUCTION)

| Service | Source | Address |
| --- | --- | --- |
| horama-emr (server) | `client-horama`, watches `packages/emr-backend/**` | horama-emr-production.up.railway.app |
| reasonable-forgiveness (web) | `client-horama`, watches `packages/emr-web/**` | www.horamaspecialisthospital.com.ng |
| Postgres | Railway Postgres | private |

Pushing to `client-horama` deploys to the live hospital. Only with the owner's explicit approval.

## Railway project `sample-emr` (Enterprise demo)

`sample-emr-backend` and `sample-emr-frontend`, both from branch `sample`.

## Branches

**All Cloud services deploy from `saas-platform`** (since 15 Dec, 11:30 Lagos). Its Cloud CI
(`.github/workflows/cloud-foundation.yml`) runs on every push that touches `cloud/`.
`saas-platform` = client-horama's app (`packages/`) + Cloud mode + `cloud/` + `staging-qa/`.
Pushing a change rebuilds only the services whose watched files changed.

| Branch | Head (15 Dec) | Purpose |
| --- | --- | --- |
| `saas-platform` | `20f9481` | **The Cloud branch.** Work for Cloud goes here (or on a short-lived branch merged into it) |
| `client-horama` | `c979052` | Horama Enterprise production code. Deploys to the live hospital; owner approval only |
| `main` | — | Default branch; holds these coordination documents (the canonical copy of `docs/cloud/`) |
| `integration/super-main` | `3fa0fe2` | Enterprise integration branch (103-model schema; the Cloud database's reference copy is in `cloud/prisma/enterprise-reference/`) |
| `sample` | — | Enterprise demo |
| `ops/cloud-horama-tenant`, `ops/cloud-staging-google-invite`, `ops/cloud-staging-horama-api-init`, `ops/cloud-staging-horama-ward-116` | — | **Superseded**: fully merged into `saas-platform`; nothing deploys from them. Keep for history; do not push to them |

### How `saas-platform` was formed (15 Dec)

Starting from `ops/cloud-horama-tenant`, `ops/cloud-staging-google-invite` and
`ops/cloud-staging-horama-api-init` were recorded as merged, taking only their Cloud-specific files
(`cloud/`, Cloud CI, `Dockerfile.cloud`, `Dockerfile.operator`, `docs/`, `staging-qa/`,
`Dockerfile.demo`). Their older `packages/` (from `integration/super-main`) was deliberately not
taken: Cloud's app is client-horama's. The previous `saas-platform` head (`a492418`) is an ancestor,
so nothing of ChatGPT's earlier work was overwritten.
