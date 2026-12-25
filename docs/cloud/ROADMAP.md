# Roadmap — Zakatech EMR Cloud

See [launch readiness](LAUNCH_READINESS.md) for the 17 December decision, evidence and remaining work.

**25 Dec checkpoint:** PR #25 merged/deployed to Cloud staging (`21c47a6`), subscription due/grace messaging and all CI passed. Draft PR #92 reconciled and all CI + 38 local security tests passed; no merchant migration, deployment, provider activation, or real money movement. Real hospital-owned TEST accounts and explicit migration approval remain gates. See HANDOVER and PROJECT_STATUS.

**25 Dec afternoon checkpoint:** Hospital registration confirmed by owner. PR #197 merged and deployed: hospital directory and clinical login URLs in the operator dashboard. PR #198 merged and deployed: seven-day read-only grace from exact due time. All four CI jobs passed per PR. Owner-approved post-grace restart (new paid month, no inactive-time arrears) was subsequently implemented and deployed by PR #201; see latest HANDOVER. See HANDOVER and PROJECT_STATUS.

**25 Dec, reactivation implementation:** draft [PR #201](https://github.com/zakatechsoftwares/horama-emr/pull/201) implements issue #199 with an explicit staging/CI migration, immutable invoice history, exact provider verification, and reconciliation queue. All four CI jobs passed; merged and deployed to staging after backup/restore rehearsal and explicit migration. Commercial provider/reconciliation readiness still gated. See HANDOVER.

**25 Dec, owner controls checkpoint:** [PR #205](https://github.com/zakatechsoftwares/horama-emr/pull/205) merged and deployed to Cloud staging (`d0edc26`); all four hosted CI jobs passed, including #204's subscription browser regression coverage. Fresh native backup, private restored-copy rehearsal, explicit guarded migration and helper disarm verified; all six staging services online. Audited suspension/reinstatement, complimentary full access without marking invoices paid, renewal watch. No real subscriber action or Enterprise change. Automated renewal reminders are next; provider sandbox readiness remains separate. See latest HANDOVER and DEPLOYMENTS.

Agreed order (owner, Claude, ChatGPT — 15 Dec 2026). Tick items in `PROJECT_STATUS.md` as they finish.

1. **Tidy staging** — ✅ `emr-backend` and its `Postgres` (with its volume) deleted 15 Dec, owner-approved.
   Still to consider: turning `cloud-staging-init` into a one-off task.
2. **One Cloud branch** — ✅ done 15 Dec: `saas-platform`, CI green, all Cloud services deploy from it.
3. **Subscriptions on the Horama screens** — ✅ on staging 15 Dec (sandbox): 14-day trial, read-only
   when unpaid, self-service sign-up, setup fee, Pay button, immediate activation, repeat-trial guard.
   Still to do: live Monnify keys (owner approval); optional phone code, CAC/licence number and trial limits.
4. **Cloud excludes attachments.** The owner excluded file storage on 15 Dec. Keep
   structured records, written reports, operation notes and printing. Verify that Cloud refuses
   uploads without affecting Enterprise. No file bucket is required for this work.
5. **Move portal functions into the hospital workspace.** [PR #27](https://github.com/zakatechsoftwares/horama-emr/pull/27) covers text branding,
   plan selection and registration. [PR #29](https://github.com/zakatechsoftwares/horama-emr/pull/29) adds administrative exports, review requests and operator status.
   Verify the linked administrator and operator flows. Operator responsibility for human review is implemented in migration 125. Migrate Google sign-in and verification, and preserve legacy links before retiring emr-frontend.
6. **Pilot with a second fictional hospital** — operator creates it → first-admin email → staff →
   one patient end to end → payment → renewal/expiry. Exercise the pages not yet tested
   (maternity/ANC, labour, ward, theatre, HMO, accountant, proprietor, payroll, certificates).
7. **Security and recovery** — ✅ on staging 16 Dec: backup restored in isolation (matches source),
   load test (20 staff, p95 50 ms, no errors), internal security review with fixes, monitoring dashboard.
   Still to do: independent external security review; monitor public registration abuse (email verification and limits live on staging since PR #85, proxy boundary confirmed; CAPTCHA deferred by owner); full clinical per-hospital
   export (owner decision on format/delivery); production alerts.
8. **Production** — separate Cloud production environment, own domain (e.g. `app.<domain>/h/<code>`),
   monitoring, then one real pilot hospital before wider release.

9. **Tenant-owned hospital payments** — owner approved Paystack, Flutterwave, Moniepoint POS and Monnify; manual cash/transfer/external POS default; no shared merchant funds or payout permissions. [Draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92) includes sandbox connection checks, fictional checkout/reconciliation and signed/authenticated notifications for three online providers. Migration 129 (Claude owns 128). 27 mocked unit tests pass; latest remote CI blocked before running by GitHub billing. Actual sandbox staging, Moniepoint terminal, clinical ledger posting, collection-only permissions/MFA, manual finance fallbacks and reversal/settlement gates remain. See HANDOVER.md.

19 Dec 2026: Cloud external finance payment recording implemented on draft PR #92 (`928246c`), including pending requisition expenses, proprietor OTP, unique external references and immutable tenant-scoped audit. Local tests 33/33; full CI/database/browser and real email test still pending. See HANDOVER.md; no deployment. Keep manual recording and the separate merchant pilot gated until safety review passes.

**Verification follow-up (19 Dec):** Latest draft head `4e5522a` includes an actual JWT/role + restricted PostgreSQL external-finance HTTP rehearsal (mock email only). Run #50459610369: empty bootstrap, access/backend build, web typecheck, restricted SQL migration 130 and three-provider signed webhook HTTP rehearsal passed (two tenants, replay, amount, revoke, clinical ledgers unchanged). Newly added finance HTTP test stopped on missing compiled `@emr/shared` in the isolation job, before any HTTP assertions; fixed shared-build step. [Newest rerun #50459902398](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50459902398) in progress at handover. Do not merge/deploy until it passes, then test actual email/browser and real hospital-owned provider sandboxes; no staging or Enterprise changes. No action needed from owner on previous billing blocker while Actions is running.

19 Dec Phase 5: scoped security review and remediation committed on draft #92 (`ea786d2`); [review](https://github.com/zakatechsoftwares/horama-emr/blob/ea786d2f3303e0ad82ab12e9144eb72763479516/docs/cloud/PAYMENT_SECURITY_REVIEW.md) explicitly NO GO for live gateway activation until actual hospital-owned sandbox/least-privilege and clinical posting/reversal evidence pass. All four checks in [run #50461215734](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50461215734) passed on `ea786d2`, including isolation and the restricted-database payment and outgoing-finance HTTP rehearsals. Real provider sandbox and clinical/browser checks remain pending.\n\nEnterprise hospitals (Horama) continue unchanged throughout.

19 Dec Phase 6: fictional browser pilot committed on draft #92, latest `c02a6db`; owner has no separate provider test accounts yet. First browser run timed out before sign-in; corrected Cloud readiness and test cleanup; [rerun #50468736173](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50468736173) blocked before jobs by GitHub billing. No deployment or live activation. See HANDOVER.md.

## 20 Dec 2026 — Owner decision: ICU/HDU and Dialysis are Enterprise only

ICU/HDU and Dialysis are **not** to be offered on Zakatech EMR Cloud at any plan. They are for Enterprise installs only (sample, then live Horama after owner approval).

- **Do not cherry-pick** #122 (ICU/HDU) or #123 (Dialysis) into `saas-platform`, and add no Cloud SQL for their tables.
- **If a later client-horama → Cloud merge brings the code in anyway,** Cloud must refuse `/api/icu` and `/api/dialysis` (all methods) and hide the menu items.
- **Fertility and ENT** stay as planned for Cloud: Fertility on Premium, ENT on Standard. Both need owner approval before porting.
- **Dialysis billing:** `lib/serviceCharge.ts` (added with #125) is shared with ENT. It can go to Cloud with ENT; the dialysis controller can't.

## 19 Dec 2026 — ChatGPT, Phase 6 fictional browser pilot PASSED (live payments still blocked)

Phase 6 fictional hospital browser pilot PASSED; run 50478907966 on ba7efc7ff21cfe4c13e43a3f5f37e9352993b9db. All 4 jobs passed; 38/38 unit tests; signed synthetic provider notifications, external finance/replay/race/rollback and cross-ledger guards, actual Next.js Chromium sign-in with real auth router and restricted DB; 401 wrong password, 429 lockout/Retry-After in second hospital, first hospital sign-in unaffected. Cash/POS/transfer wallet 100+125+75=300, repeated reference denied; POS partial invoice 200/1000, overpayment blocked; accountant read only; wallet deduction 100 gave wallet 200, invoice paid 300, due 700; no external integration. Corrected void function deserialization in durable login throttle (migration 128 already in base), no scope/permission or DB migration change. Base Cloud staging may be affected; coordinate auth-only fix separately, no staging/Enterprise deployment, no live or sandbox gateway activation. Real hospital-owned test credentials, actual Resend delivery, provider/terminal and clinical/HMO/reconciliation/reversal security gate remain. Keep draft unmerged. [Successful CI evidence](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50478907966). [Draft #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), active branch `codex/cloud-merchant-payments-20261217`; earlier run 50468736173 attempt 2 exposed real 500 sign-in from Prisma 5's unsupported void column. Fixed both failure/success functions with text casts and real lockout regression; no weakened rate limit. ChatGPT retains branch until explicit handover; Claude should avoid editing it. No live credentials or real patients used. No deployment or billing settings changed.
