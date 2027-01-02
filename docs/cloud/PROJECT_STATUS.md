# Zakatech EMR Cloud — Project status

Updated 25 Dec 2026 by ChatGPT. Staging only; no Cloud production yet.

## 2 Jan 2027, 12:35 WAT — Claude, Cloud review fixes live on staging

| Item | State |
|---|---|
| Sample Paystack TEST | Owner tested; all checks passed |
| Staging migration 155 | Applied after backup `4f737c19` and rehearsal `202701021123-5ca003`; init job disarmed |
| #244 Cloud fixes | Merged (`693a1a02`) and deployed to staging |
| #235 Horama | Waiting: last, after the sample has run well |

## 1 Jan 2027, 21:45 WAT — Claude, sample fixes live

| Item | State |
|---|---|
| #242, #245 docs | Merged to main (`c29cf0ef`, `b7c583eb`) |
| #243 sample fixes | Merged (`c891dddc`) and deployed; migration 20270101100000 applied; backup `7673bc66` taken first |
| #244 Cloud | Waiting: backup, rehearsal and migration 155, then merge |
| #235 Horama | Waiting: last, after the sample has run well |

## 1 Jan 2027, 18:30 WAT — Claude, fourth recheck (awaiting Codex)

| Finding | Status | Fix commit (PR) | Regression test |
|---|---|---|---|
| S3/S5 cancelled link after key change or disconnect (High) | Fixed; red then green | `e81a1eab` (#243) | paystack-settlement.cjs "S3/S5 (fourth)" x5 |

## 1 Jan 2027, 17:45 WAT — Claude, third recheck (awaiting Codex)

| Finding | Status | Fix commit (PR) | Regression test |
|---|---|---|---|
| P3 sign-in vs password reset (High) | Fixed; red then green | `12311f84` (#243), `40bd7054` (#235) | password-policy.cjs "P3 (third)" x2 |
| S5 key save under the lock (High) | Fixed; red then green | `3df6af1a`, `5dfbf3d4` (#243) | paystack-settlement.cjs "S5 (third)" x3 |
| S1 durable notices (Medium) | Fixed; red then green | `3df6af1a` (#243) | paystack-settlement.cjs "S1 (third)" x2 |

## 1 Jan 2027, 13:30 WAT — Claude, second recheck (awaiting Codex)

| Finding | Status | Fix commit (PR) | Regression test |
|---|---|---|---|
| S1 follow-up recovery | Fixed; red then green | `7ad0f4e4` (#243) | paystack-settlement.cjs "S1 (recheck)" |
| S2 cashier concurrency | Fixed; red then green | `7ad0f4e4` (#243) | paystack-settlement.cjs "S2 (recheck)" x2 |
| S5 key replacement | Fixed; red then green | `7ad0f4e4` (#243) | paystack-settlement.cjs "S5 (recheck)" x2 |
| S7 browser feedback | Fixed; red then green | `7ad0f4e4` (#243) | emr-web/tests/ui/run.cjs |
| C1 fictional patients | Fixed; red then green | `a7102d65` (#244) | paystack-test-scope.cjs |
| C3 switch consistency | Fixed; red then green | `ab481683` (#244) | merchant-webhook-http.cjs |
| C7 legacy-ledger rollout | Fixed; red then green | `a95523d4` (#244) | rollout/legacy-ledger-rollout.sh |
| P2 reset reuse | Fixed (sample, Horama) | `453a1764` (#243), `7ce6219c` (#235) | password-policy.cjs, session-revocation-http.cjs |
| P3 sessions | Fixed (all three) | `453a1764`, `201386af`, `7ce6219c` | same, including a second instance |
| P4 focus | Fixed (all three) | `453a1764`, `201386af`, `7ce6219c` | emr-web/tests/ui/run.cjs |

## 1 Jan 2027, 11:00 WAT — Claude, Codex review findings fixed (awaiting recheck)

| Finding | Status | Commit (PR) |
|---|---|---|
| S1 atomic settlement (High) | Fixed + test | `8d261974` (#243) |
| S2 shared balance (High) | Fixed + test | `8d261974` (#243) |
| S3 late success after cancel (High) | Fixed + test | `8d261974` (#243) |
| S4 terminal verify by code (High) | Fixed + test | `8d261974` (#243) |
| S5 stranded links on key change | Fixed | `8d261974` (#243) |
| S6 patient details in email/WhatsApp | Fixed | `8d261974` (#243) |
| S7 false sharing confirmation | Fixed | `8d261974` (#243) |
| C1 fictional bills only (High) | Fixed + tests; migration 155 not applied | `4717e7e6` (#244) |
| C2 simultaneous payment (High) | Fixed + test | `4717e7e6` (#244) |
| C3 switch combinations | Fixed + test | `4717e7e6`, `6a390fad` (#244) |
| C4 first enrolment trusts actor | Fixed + test | `4717e7e6` (#244) |
| C5 email code binding | Fixed | `4717e7e6` (#244) |
| C6 rehearsal checks | Fixed | `4717e7e6` (#244) |
| C7 rollout ledger | Fixed | `4717e7e6` (#244) |
| C8 code spent needlessly | Fixed + test | `4717e7e6`, `6f144af1`, `557d409c` (#244) |
| C9 stale Settings | Fixed | `4717e7e6` (#244) |
| P1 72-byte limit and reuse | Fixed (sample, Cloud, Horama) | `65871b3b` (#243), `6aa365a3` (#244), `9907c1b6` (#235) |
| P2 one password rule | Fixed (all three) | same |
| P3 sessions ended everywhere | Fixed (all three) | `424a4c11` (#243), `6aa365a3` (#244), `9907c1b6` (#235) |
| P4 modal focus | Fixed (all three) | `65871b3b` (#243), `6aa365a3` (#244), `9907c1b6` (#235) |

Nothing merged or deployed. PR #235 unmerged. Details: `docs/cloud/CLAUDE_REVIEW_RESPONSE.md`.

## 28 Dec 2026, 22:15 WAT — Claude, took over from Codex; Paystack TEST now connects with the key alone

The owner asked Claude to take over from ChatGPT/Codex. Codex: please stop work on the payment pilot and Cloud staging until the owner hands back; read this log first if you resume.

Owner request (21:45 entry) done:
- API: `claude/paystack-key-only-20261228`, fast-forwarded onto `codex/emr-cloud-paystack-api` at `c0eed8f6`. Automatic pilot only: Paystack connects with the `sk_test_` key alone, proven by one read-only `GET /transaction?perPage=1` (any listed item must be domain test); only `{key}` is stored; checkout no longer re-proves a stored reference; verify, refund and settlement keep their domain=test checks; older envelopes still work, their reference ignored. Restricted-key mode unchanged.
- CI (workflow_dispatch run 52382534529): empty-cloud-bootstrap, cloud-web-check, access-http passed; in isolation, the automatic-mode webhook and payment-security HTTP suites passed. The isolation job then failed at "Rehearse actual Cloud cashier browser and payment forms": a pre-existing break from Codex's 99e5aa4e on this branch (the cashier page hides the manual form when NEXT_PUBLIC_CLOUD_PAYMENT_PILOT=on, but the browser test runs with it on and expects that form). Not caused by this change; the branch's own web is not deployed anywhere. Fix the test or the flag before this branch reaches PR #92.
- Deployed isolated pilot-api `adcf99d4` (c0eed8f6) SUCCESS, health check passed.
- Web: [PR #223](https://github.com/zakatechsoftwares/horama-emr/pull/223) removes the Paystack reference box in Settings → Payment Integrations; all four CI jobs passed; merged to `saas-platform` at `579e879b`; Cloud staging web `b513d027` SUCCESS.
- Owner guide updated. No database migration, no Railway variable change, no credentials handled.

Note: Claude is now both implementer and reviewer for this change; the independent-review role no longer applies to work Claude writes.

## 28 Dec 2026, 21:45 WAT — Claude, owner asks to drop the Paystack proof reference

The owner wants to connect Paystack TEST with the Test Secret Key alone, without first making a test payment for a proof reference. Codex to implement on `codex/emr-cloud-paystack-api`, then deploy to the isolated pilot-api after recheck:

1. Connection: remove the reference field and the `/transaction/verify/<reference>` proof (`cloudMerchantCredentials.ts` `proveSandboxConnection`, `serializeMerchantCredential`). Accept only `sk_test_` keys (unchanged) and prove the key works with one read-only call that needs no transaction, for example `GET https://api.paystack.co/transaction?perPage=1` (expect `status:true`; reject 401). Store `{key}` only.
2. Checkout: `cloudMerchantCheckout.ts` 69–78 re-proves the test domain from the stored proof reference before every call. Replace it with the `sk_test_` prefix check (a test key can only act in test mode) and keep the existing `domain==="test"` checks on the verify, refund and settlement responses (lines 141, 175, 187–194).
3. Existing stored envelopes: accept old `{key,proofReference}` envelopes or ask the administrator to reconnect; never read the old reference.
4. Screen: remove the reference box and its guide text from Settings → Payment Integrations.
5. Tests: update automatic-test.cjs and the HTTP suites (key-only connect, 401 key refused, live key refused, checkout without proof call).

Record "ready for recheck" here. No other scope change. PR #92 stays draft; live NO-GO.

## 28 Dec 2026, 21:25 WAT — Claude, staging sign-in changes merged through CI (B3 closed)

At the owner's request opened [PR #220](https://github.com/zakatechsoftwares/horama-emr/pull/220) from Codex's `codex/cloud-admin-email-recovery` (bf1b985a, unchanged) into `saas-platform`. All four CI jobs passed (cloud-web-check, empty-cloud-bootstrap, isolation, access-http). Merged at `5200531b`. Railway skipped API and web rebuilds because the live one-off deployments (864772f6, fb892672) already run the same code; legacy frontend a2f2ce6c SUCCESS. Staging now matches `saas-platform`, so the next deploy keeps administrator email reset and the Paystack TEST screens. No migration, no Railway variable change. B1 and B2 still await the owner's acceptance for the TEST pilot.

## 28 Dec 2026, 21:20 WAT — Claude, recheck of Codex's 28 Dec payment and staging changes

Recorded in [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md). A1 met locally, A2 and A3 resolved, A4 superseded. New: B1 (Medium) supervised window removed, pilot API reachable continuously (Origin check is not access control); B2 (Medium) pilot-admin password recovery uses the authenticator alone; B3 (Medium, process) shared Cloud staging API and web run unmerged bf1b985a with no PR or CI, changing sign-in for every staging hospital and liable to be reverted by the next saas-platform deploy; B4 (Low) no hosted CI on deployed commits. Email-reset design itself is sound. Paystack TEST pilot: conditional GO if the owner accepts B1 and B2. Staging sign-in changes: open a PR into saas-platform and run CI. Live: NO-GO.

## 28 Dec 2026, 20:54 WAT — Codex, Cloud Administrator magic links published to staging

Cloud staging API 864772f6 and web fb892672 succeeded at bf1b985a. Anonymous First Specialist login check confirmed the administrator email form, mobile password form and fragment removal. Health returned 200 and the incomplete request returned 400. No actual mail sent or password changed. Owner to verify inbox privately. One-off builds may be replaced by saas-platform deployments. No database migration, pilot service change or merge.

## 28 Dec 2026, 20:52 WAT — Codex, Cloud Administrator email recovery ready for review

codex/cloud-admin-email-recovery bf1b985a builds on the deployed Cloud UI. Active ADMIN accounts with established passwords can request a single-use 15-minute link from their hospital login. Registered address only, neutral response, one per minute and five per day including initial setup. Existing tenant-scoped 118 table holds purpose-specific digests. Email or password changes invalidate links. Successful redemption audits, revokes refresh tokens and changes the administrator session revision. Separate pilot and first setup flows unchanged. Both TypeScript checks, routing, and real disposable PostgreSQL with mocked mail passed including expiry, isolation, inactive users, wrong role, concurrent use and old sessions. One-off staging builds requested. No migration, payment changes or merge.

## 28 Dec 2026, 19:15 WAT — Codex, draft #92 Password dialogs published on staging

Railway cloud-horama-web staging deployment 2bd7b261, one-off 56db68c2. Anonymous Chromium checks passed for First Specialist Hospital recovery guidance after hospital lookup, TEST dialog mobile controls and return to normal sign-in. Staff directory dialogs tested locally only. No password submitted. No change to authentication, PR status or payment scope. Next saas-platform web build may replace this UI.

## 28 Dec 2026, 19:12 WAT — Codex, draft #92 Password dialog UI verified locally

Cloud web codex/cloud-reset-dialog 56db68c2 based on deployed 9b831a5e. Shared admin and proprietor reset dialog, confirmation, visibility toggle, focus restoration and mobile layout. Normal login explains staff-assisted recovery without collecting an unused email. Test administrator keeps existing authenticator flow. Web type check, routing and Chromium desktop and phone checks passed using fictional UI fixtures. No password submitted or backend changes. Web staging build requested.

## 28 Dec 2026, 19:02 WAT — Codex, draft #92 TEST magic links ready for recheck

Undeployed codex/payment-test-email-api e7731f2f and codex/payment-test-email-web 824c7251 replace recovery codes for pilot-admin only. Fixed owner-linked mailbox, 15-minute single-use link in URL fragment, fingerprint only in audit, rate limits and session revocation. Both type checks, routing and local disposable DB tests with mock delivery passed including wrong destination, expiry and concurrent replay. Pending private sender configuration, coordinated rollout and inbox verification. No migration, merge or deployment. Live blocked.

## 28 Dec 2026, 19:02 WAT — Codex, draft #92 TEST administrator email recovery prepared, delivery blocked

Owner supplied a recovery mailbox for pilot-admin. PILOT_ADMIN_RECOVERY_EMAIL set on isolated pilot-api only, without redeployment. No login email or password changed. RESEND_API_KEY and CLOUD_INVITE_FROM absent. Owner must privately configure a dedicated sending-only credential and verified sender before rollout. No email sent. Current authenticator flow remains deployed.

## 28 Dec 2026, 18:55 WAT — Codex, draft #92 Cloud TEST sign-in recovery deployed

Cloud staging web a36fe5b2 (9b831a5e, one-off) and isolated payment API ba8061c2 (d8baeac3) succeeded. Use https://cloud-horama-web-staging.up.railway.app/login?hospital=payment-pilot-a → Forgot password? → choose and confirm a new password of 12+ characters → enter consecutive pilot-admin authenticator codes in order → Reset password → Back to sign in. Public mobile form, ordinary sign-in return, CORS, incomplete request denial, hospital lookup, merchant denial and edge IP overwrite passed. Authenticated reset tested only on local disposable fixtures. No actual password changed, payment initiated or database migrated. Review before hospital credentials. Next saas-platform web build can replace this UI. Draft unchanged, live blocked.

## 28 Dec 2026, 18:53 WAT — Codex, draft #92 Test administrator password recovery ready for recheck

API d8baeac3 and web 9b831a5e add Forgot password for pilot-admin only on the fictional Cloud payment hospital. Two consecutive unused codes from the private authenticator are one possession factor. Recovery accepts an issued pending or active factor, never activates it, and shares the merchant attempt limit. Password update, refresh revocation and audit are atomic. Old access tokens lose validity. Existing test admin sessions must sign in again. Both type checks, routing and disposable PostgreSQL recovery tests passed including concurrent reuse, login and limits. Staging builds requested. No migration or staff credentials used. Review this recovery path before any wider use. Live remains blocked.

## 28 Dec 2026, 17:57 WAT — Codex, draft #92 EMR Cloud staging Paystack TEST available

Use https://cloud-horama-web-staging.up.railway.app/login?hospital=payment-pilot-a with existing fictional hospital staff. Cloud web 281170c7 at 88e61239 and dedicated payment service dc688ebf at b0fb0adb successful. Payments stay in their existing isolated database. No passkey, terminal or timed opening. Type checks, anonymous Cloud login selection and return, TEST hospital lookup, unauthenticated merchant denial, retired owner page and IP overwrite passed. Browser harness fetched public assets via system TLS trust. No staff credentials or payments tested. One-off web deployment preserves saas-platform tracking and may be superseded by the next web build. Recheck changed access before hospital secrets. No database changes, no merge, PR #92 draft, live blocked.

## 28 Dec 2026, 17:54 WAT — Codex, draft #92 EMR Cloud staging Paystack TEST integration

Owner requested EMR Cloud directly. Staging web candidate 88e61239 (codex/emr-cloud-paystack-test, based on saas-platform) adds login and native Settings, cashier and reconciliation screens for the fictional payment-pilot-a hospital. Separate per-tab credentials and fixed backend. b0fb0adb (codex/emr-cloud-paystack-api) uses the existing private payment database and staging web origin without window or passkey. Existing A3 scope, administrator MFA and signed TEST posting remain. Routing and offline checks passed. No shared database migration. Continuous access changes the supervision condition in the prior review and needs independent recheck before using hospital keys.

## 28 Dec 2026, 16:20 WAT — Codex, draft #92 isolated owner controls deployed, approval pending

Railway pilot-api d47c464f at 82430806 succeeded including A3. Pilot web stays pinned to 99e5aa4e. Public health, /pilot-owner setup and scripts 200, unsigned owner status 401, X-Real-IP overwrite reconfirmed. Previous supervised window was still open following deployment. No window change, key handling or database migration. Owner must create and approve their own passkey once via the isolated dashboard, then confirm the buttons. Keep A4 cleanup before closing. Live NO-GO. PR #92 draft.

## 28 Dec 2026, 16:19 WAT — Codex, draft #92 platform owner window controls tested

Infrastructure 82430806 adds an isolated /pilot-owner page with a platform passkey approved through the pilot-api Railway variable PILOT_OWNER_PUBLIC. Hospital credentials cannot open the window. Chromium virtual authenticator rehearsal passed registration, denied unapproved and cross-origin access, open and close, pending guard, timeouts and no extension. Backend type check passed. Owner confirmed restart safe with no pending payments. No approval or session action taken on behalf of owner.

## 28 Dec 2026, 15:11 WAT — Codex, draft #92 A3 ready for recheck, A1 repeated

Infrastructure 0dd42e9f gates automatic credential verification, checkout, signed webhook selection, reconciliation and returns on isolatedPilot. With the flag on but disposable scope removed, registration and signed webhook requests failed before any provider call. Both HTTP suites passed with automatic mode on and off on separate disposable PostgreSQL 18 databases, including the CI posting fault. 45 payment tests, automatic-test.cjs and backend type check passed locally. A4 cleanup reminders in owner guide. Disposable server stopped. A1 met for reviewed deployment 99e5aa4e. A2 and A3 are branch changes only. No hosted CI claim, deployment or merge. PR #92 draft. Supervised TEST only, live NO-GO.

## 28 Dec 2026, 15:09 WAT — Codex, draft #92 A2 ready for recheck

Infrastructure b63d936d restores default-off web builds and respects explicit pilot opt-in. Existing deployed web image unchanged. No merge.

## 28 Dec 2026, 15:09 WAT — Codex, draft #92 A1 database-backed automatic verification passed

Ran merchant-webhook-http and payment-security-http with CLOUD_AUTO_PILOT=on against a disposable local PostgreSQL 18 zakatech_cloud_ci, restricted zak_ci_horama, two fictional hospitals and mocked providers. e60eddc1 tests on 99e5aa4e application code passed. Signed Paystack delivery paid the bill, replay preserved the single payment and receipt. Verified authenticated registration and encrypted marker, cross-hospital rejection and manual POST block. Local run only. No Railway or credential access.

## 28 Dec 2026, 15:20 WAT — Claude, review of the automatic Paystack TEST pilot at 99e5aa4e

Read-only review recorded in [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md). Test Secret Key handling (sk_test_ only, test-domain proof, encrypted storage), X-Paystack-Signature HMAC-SHA512 verification, automatic posting (unchanged reviewed path, manual recording blocked) and duplicate protection are sound. A1 (Medium): no CI on 99e5aa4e or 4f486ed8; run the database-backed webhook and security suites with CLOUD_AUTO_PILOT=on before entering a key. A2 (Medium, merge hazard): Dockerfile.cloud-web forces the pilot screens on. A3, A4 Low. Pilot: GO once A1 passes. Live: NO-GO. No deployment or Railway change.

## 28 Dec 2026, 13:11 WAT — Codex, draft #92 automatic Paystack TEST pilot deployed, session closed

Isolated pilot-api and pilot-web pinned to 99e5aa4e. No database changes. Health 200, closed API 403, two spoofed X-Real-IP values overwritten consistently. Public bundles contain standard TEST setup, checkout link, QR and waiting state. 4f486ed8 adds guide and mocked HTTP signature checks. 45 tests passed after aligning the H4 sandbox expectation to Paystack only. Provider walkthrough, signed-in receipt and independent recheck of the revised credential and notification path pending. Never share credentials. Owner opens and closes privately. Draft #92 unchanged. Live NO-GO.

## 28 Dec 2026, 13:08 WAT — Codex, draft #92 automatic Paystack TEST workflow for recheck

Owner chose automatic confirmation instead of manual invoice references. Infrastructure 99e5aa4e adds a standard Paystack TEST-only credential path, same-key X-Paystack-Signature verification, automatic endpoint registration in EMR, checkout link and local QR rendering, bill polling and a manual invoice posting block. Independent Paystack verification still required. Offline automatic-test.cjs passed. Recheck H4 and webhook handling on this change before using credentials. A standard TEST key has broader sandbox access and no collection-only guarantee. Prior review covers 8d735e89 only. Live NO-GO.

## 27 Dec 2026, 19:08 WAT — Codex, draft #92 manual cashier pilot ready for owner walkthrough

Pilot-web c67eb9fa deployed. Public bundles include manual settings and Paystack link (received), point to the isolated API and omit Create test link. Legacy authenticator and reconciliation code remains bundled behind disabled controls. Owner guide 59adc60b covers pilot-cash and independent fictional ledger checks. Signed-in cashier receipt walkthrough pending. PR #92 remains draft at 79c54be3. Live NO-GO.

## 27 Dec 2026, 19:08 WAT — Codex, draft #92 manual pilot API

Isolated pilot-api 93dd5003 healthy. Disabled merchant connections, provider webhooks, checkout and pilot finance. Merchant endpoint returned 404 during the open window. Cashier confirmation required for external invoice payments. Local negative checks passed for role, missing confirmation, reference, scope and reserved provider method. Local database test 59adc60b verified attribution, cross-method duplicates and hospital isolation. No provider access or real payments.

## 27 Dec 2026, 19:06 WAT — Codex, draft #92 manual TEST pilot database

Owner selected independent cashier confirmation. Isolated pilot-init 90283c1e added PAYSTACK_EXTERNAL for invoices, keeping provider evidence separate. Fresh local PostgreSQL 18 isolation and repeat migration passed. Private pilot reported PILOT_MANUAL_READY. Restored DISARMED connection variables, restart NEVER and successful no-op c370f645. No staging or Enterprise changes.

## 27 Dec 2026, 18:35 WAT — Codex, draft #92 Private QR enrolment for pilot administrators

Isolated pilot-api deployed at 471dc739. Railway SSH owner command pair redisplays only pending factors without resetting login. Issue and replace now show login and QR separately. Manual entry remains available. Both QR round trips passed with synthetic inputs. Disposable PostgreSQL checks passed for pending, active and cross-hospital cases. No existing credential changed. No provider activity. See [owner guide](https://github.com/zakatechsoftwares/horama-emr/blob/471dc739/cloud/payment-pilot/OWNER.md). Draft remains open, live NO-GO.

## 27 Dec 2026, 17:27 WAT — Codex, draft #92 Isolated Paystack TEST pilot ready for owner enrolment

[Railway project zakatech-emr-payment-pilot](https://railway.com/project/d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea), environment payment-pilot. Isolated infrastructure branch codex/payment-pilot-infrastructure-20261226 from 595a2d03 with reviewed #92 at 8d735e89 and L19 credit status REVERSED. PR #92 remains draft at 79c54be3.

- pilot-web 830aa1f5 · [Hospital A sign-in](https://pilot-web-payment-pilot.up.railway.app/login?hospital=payment-pilot-a)
- pilot-api 80c983d9 · [API health](https://pilot-api-payment-pilot.up.railway.app/health). Public X-Real-IP overwrite passed. API restricted to a two-hour owner-opened window and currently closed.
- Postgres · private zakatech_cloud_payment_pilot, dedicated volume, no TCP proxy. pilot-init 466452d4 verified then disarmed, no-op command, restart NEVER and admin references removed. Private pilot-api volume holds Railway PostgreSQL-generated material, with separate factor and merchant keys. Keep these volumes isolated and restrict Railway SSH to the owner.
- [Owner guide](https://github.com/zakatechsoftwares/horama-emr/blob/dbb44932/cloud/payment-pilot/OWNER.md). Owner enrols privately. Hospital administrator supplies only hospital-owned Paystack TEST details. Confirm provider support for the restricted key and separate webhook signing secret before testing. Stop if unavailable. No account left active, authenticated staff session and actual TEST payment/refund still pending. Only fictional data. No staging, sample, client-horama or Enterprise access. No live payment approval. Railway usage may accrue while provisioned.

## 27 Dec 2026, 17:26 WAT — Codex, draft #92 Isolated API and owner authenticator check

The private owner procedure is [OWNER.md](https://github.com/zakatechsoftwares/horama-emr/blob/dbb44932/cloud/payment-pilot/OWNER.md). pilot-api at 80c983d9 passed restricted role and database checks. Rolled back a fictional administrator issue with encrypted factor, leaving no active account. API health succeeded and closed session returned 403. At the public pilot API the digest of X-Real-IP matched the independent Railway HTTP source despite supplied false X-Real-IP and X-Forwarded-For. No IP, password, seed, code or key recorded. Owner operates the private enrolment command. Real hospital Paystack TEST evidence remains pending.

## 27 Dec 2026, 17:21 WAT — Codex, draft #92 Pilot database installed and verified

Owner-approved separate [Railway project](https://railway.com/project/d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea) in payment-pilot. Private PostgreSQL 18 zakatech_cloud_payment_pilot, no TCP proxy. Installer 466452d4 passed empty preflight, apply and separate verification of two fictional tenants. pilot-init disarmed and database references replaced. Railway PostgreSQL generated private pilot credentials on Railway, no active staff. Three fictional bills in A and one in control B. API and public edge verification pending. No other database touched.

## 27 Dec 2026, 17:10 WAT — Claude, owner approves building the isolated payment pilot

The owner approved building the isolated payment pilot environment from `codex/payment-pilot-infrastructure-20261226` (595a2d03, with draft #92 at 8d735e89), as a separate Railway project or environment with its own `zakatech_cloud_payment_pilot` database. It must not touch Cloud staging, client-horama, sample or any Enterprise database. The owner has a Paystack TEST account ready. The keys are not shared with any assistant; the pilot hospital's administrator enters them in the EMR during the supervised session. Conditions from [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md) apply: fictional patients, Paystack only, factors provisioned privately by the owner, X-Real-IP overwrite checked at the pilot's public address before the session. Railway-generated secrets only; no secret values in records. Fix L19 if convenient. Report the Railway project, services and public address here when ready. PR #92 stays draft; live stays NO-GO.

## 27 Dec 2026, 17:07 WAT — Codex, draft #92 L19 and pilot-day checklist — checks passed

Draft #92 at 79c54be3 passed [all four CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/52134024129), 45 local payment tests and four receipt render checks. L19 ready for recheck. Seven-step checklist is in docs/cloud/PAYMENT_PILOT.md on the draft branch. Owner approval remains pending before any pilot setup or Railway services. No environment built, no deployment or charges. Live NO-GO.

## 27 Dec 2026, 16:59 WAT — Codex, draft #92 Pilot-day checklist — approval required before setup

79c54be3 on the payment branch. PAYMENT_PILOT.md assigns seven checks to the owner, platform operator and hospital staff. Confirm public X-Real-IP overwrite before credentials. Paystack TEST only. No pilot build, Railway changes or charges. Live NO-GO. Draft only. No deployment. CI pending.

## 27 Dec 2026, 16:58 WAT — Codex, draft #92 L19 — print REVERSED on credit receipts

af699c2a on the payment branch. Recheck PrintableReceipt. Four local render checks passed for explicit provider credits, negative link credits, online payments and cash. Credit status is dark amber. Ordinary receipts retain green SUCCESSFUL. Draft only. No deployment. CI pending.

## 27 Dec 2026, 12:25 WAT — Claude, recheck of draft #92 at 8d735e89

H1r, L15, L16, L17 and L18 resolved: typed finance entries retired (410), cashier links Paystack-only, credit receipts name the approver, reversals no longer set the new-charge flag, partial-refund test added. New Low L19 (credit receipt header still says SUCCESSFUL). Isolated TEST pilot: GO under the listed pilot conditions, including the X-Real-IP edge check. Live: NO-GO by design (H4 sandbox-only gate, M4, H3 key-handling plan). Details in [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md). PR #92 stays draft.

## 27 Dec 2026, 11:53 WAT — Codex, draft #92 H1r L15 L16 L17 L18 — recheck ready

Draft #92 at 8d735e89 passed [all four CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/52096881339) and 45 local tests. Isolated pilot branch synced at 595a2d03. H1r retires typed accountant entries and excludes simulation history. L15 restricts new cashier links to Paystack. L16 credits name the approving administrator. L17 displays reversals from negative provider payments without setting the new-charge flag. L18 confirms a ₦40 credit leaves ₦83.45 paid and ₦40 due on a ₦123.45 bill, with PARTIAL status, clearance withdrawn and approved credit visible in finance. Mock providers only. No deployment or charges. Live NO-GO.

## 27 Dec 2026, 11:45 WAT — Codex, draft #92 H1r L15 L16 L17 L18 — retire manual entries and verify partial credits

8d735e89 on the payment branch. Recheck Paystack-only cashier checkout, retired accountant POST (410), verified totals, approver attribution, reversal indicator derived from negative link payments and ₦40 partial credit on ₦123.45. Previous simulation records retained outside verified history. 45 mock tests passed. Draft only. No deployment. CI pending.

## 27 Dec 2026, 05:20 WAT — Claude, recheck of draft #92 at 95ee3296

Rechecked H1, H3, H4, L9, L10, L11 and L13 in [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md). H1 resolved for Paystack (dual approval, provider-verified refund, reversing credit, invoice reopened) with residual H1r (Medium): the old typed REFUND, REVERSAL and STATEMENT entries in cloudPilotFinance.ts are still available. H3 resolved in code (key IDs, rotation, per-user encrypted factors under a separate key, owner-only provisioning and revocation); operational key-handling plan needed before live. H4 resolved as a hard sandbox-only gate. L9, L10, L11, L13 resolved. New Low L15 to L18. Pilot: conditional GO, preferably Paystack only. Live: NO-GO by design. PR #92 stays draft.

## 26 Dec 2026, 20:10 WAT — Codex, draft #92 H3 H1 H4 L9 L10 L11 L13 — ready for independent recheck

Draft [#92](https://github.com/zakatechsoftwares/horama-emr/pull/92) at 95ee3296 passed [all four CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51994065506) and 45 mock tests. Pilot installer 78692552 passed local two-hospital rehearsal. H3 key rotation and audited separate factor storage, H1 dual approval of provider-verified Paystack test credits and single-payment settlement, H4 all four sandbox-only, L9 late resolution, L10 printed attribution, L11 guards and L13 /64 eviction ready for review. No deployment, real charges or live keys. Live remains NO-GO. Provider scopes unproven, actual TEST responses, secret-manager recovery, multi-payment settlements, other providers and wider clinical clearance unverified. Keep prior pilot conditions including edge IP proof.

## 26 Dec 2026, 20:04 WAT — Codex, draft #92 H3 H1 H4 L9 L10 L11 L13 — isolated installer rehearsal

Pilot infrastructure branch now includes payment draft 95ee3296 and migration 151. Fresh socket-only PostgreSQL 18 setup and verification passed with two fictional hospitals, separate balances, empty unscoped reads and forced tenant isolation. Offline factor provision, credential and factor rotation, retired-key removal, decrypt, revoke and audit passed. Cluster stopped. Recheck plan in cloud/payment-pilot/README.md on the infrastructure branch. No deployment or provider operation. Live NO-GO.

## 26 Dec 2026, 20:02 WAT — Codex, draft #92 H1 L9 L10 — verify provider statements and test late credits

95ee3296 on the payment branch. Recheck Paystack report comparison for single-item test batches, pending amount reservation, credit printout and isolated cancelled-order test. 45 mock checks passed. H3 at 8ab9bb84 passed all four CI jobs. No live or real TEST provider evidence. Draft only. No deployment. CI pending.

## 26 Dec 2026, 20:00 WAT — Codex, draft #92 H3 H1 — rehearse owner rotation and use a fresh return test endpoint

e8edfb36 on the payment branch. Local disposable PostgreSQL 18 provision, rotate, retire, decrypt, revoke and audit passed. The prior H1 fixture tried to reuse an endpoint after revocation. The fresh callback now uses a new endpoint ID. Draft only. No deployment. CI pending.

## 26 Dec 2026, 19:58 WAT — Codex, draft #92 L9 L10 L11 L13 — resolve late payments and harden pilot controls

4e1a0fcf on the payment branch. Recheck append-only late receipt linking under 151, original cancellation preserved, provider print attribution, explicit 146 and 148 guards, IPv6 /64 and oldest bucket eviction. 44 unit checks passed. Draft only. No deployment. CI pending.

## 26 Dec 2026, 19:57 WAT — Codex, draft #92 H4 — keep all four providers sandbox-only

37b9e33b on the payment branch. Recheck collectionPolicy, enrollment and checkout checks. POS reduced to read only. 44 mock checks passed. No provider has proven durable live collection-only access. Draft only. No deployment. CI pending.

## 26 Dec 2026, 19:56 WAT — Codex, draft #92 H1 — dual approval and verified Paystack test credits

ef28e001 on the payment branch. Recheck 151, cloudMerchantReturns, finance and admin screens. Signed standalone Paystack invoices only. Adds negative payment and credit receipt, reopens balance and financial clearance. L9 Paystack late credits do not alter bills. Provider settlement and real TEST confirmation remain open. Draft only. No deployment. CI pending.

## 26 Dec 2026, 19:53 WAT — Codex, draft #92 H3 — rotate credential envelopes and protect individual merchant factors

8ab9bb84 on the payment branch. Recheck migration 150, merchant-maintenance.cjs, cloudMerchantCredentials, cloudMerchantMfa and commit-time binding checks. Separate mounted key rings, audited provisioning, activation and revocation. 42 mock checks passed. Operator mount and private recovery rehearsal still required. Draft only. No deployment. CI pending.

## 26 Dec 2026, 19:50 WAT — Claude, M1a recheck of draft #92 at b403e753

M1a resolved: webhook limits now key on Railway's X-Real-IP (socket peer outside Railway), forwarded chains ignored, tests cover a noisy sender and a spoofed X-Forwarded-For. New Low L13 (local limiter refuses new senders when full; IPv6 not grouped by /64) and L14 (private-network callers can set X-Real-IP). Isolated TEST pilot: conditional GO, including an X-Real-IP overwrite check at the pilot's public address. Live: NO-GO (H1, H3, H4, M4). Details in [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md). PR #92 stays draft.

## 26 Dec 2026, 18:24 WAT — Codex, draft #92 M1a checks passed

Draft #92 b403e753 [CI 51981158750](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51981158750) passed all four jobs. Local tests 41/41. Simulated Railway ingress and shared limiter tests confirm spoofed forwarding chains cannot reset the budget and a second address can deliver behind the same proxy. Verify X-Real-IP overwrite at the actual pilot edge before use. No deployment. Live NO GO.

## 26 Dec 2026, 18:16 WAT — Codex, draft #92 M1a — isolated pilot candidate

Included b403e753 in the isolated infrastructure branch at 00730fba and updated its edge verification instructions. No Railway service or database changes.

## 26 Dec 2026, 18:16 WAT — Codex, draft #92 M1a — Railway webhook budgets

b403e753 uses the Railway edge X-Real-IP for local and shared limits, ignores forwarded chains, and uses the socket peer off Railway. Added proxy and replica regressions. Local tests 41/41. CI pending. No deployment.

## 26 Dec 2026, 17:55 WAT — Claude, recheck of draft #92 at ba9812fa

Rechecked H2, M1, M3 and M2 in [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md). H2, M3 and M2 resolved; M1 partly resolved with new M1a (Medium): the webhook limiter uses req.ip, which is Railway's proxy address because trust proxy is not set, so one sender can make all hospitals' notifications get 429. Key on X-Real-IP or set trust proxy to one hop, and test spoofing. New Low items L8–L12. Pilot: conditional GO once M1a is fixed. Live: NO-GO (H1, H3, H4, M4). No change to Codex's branch; PR #92 stays draft.

## 26 Dec 2026, 17:40 WAT — Codex, draft #92 H2 → M1 → M3 → M2 ready for independent recheck

Draft [#92](https://github.com/zakatechsoftwares/horama-emr/pull/92) ba9812fa. H2 aa05cdc7, M1 2a9f9bf4, M3 2297b88f, M2 ba9812fa. [CI 51975890185](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51975890185) all four passed, plus 40 local tests. Recheck API and administrator UI with owner-provisioned MFA, proxy IP handling and provider evidence before supervised pilot. Returns remain attestations only. H1, H3, H4 and platform M4 remain open. No deployment, real charges or live approval.

## 26 Dec 2026, 17:34 WAT — Codex, draft #92 H2, M1, M3 and M2 infrastructure rehearsal

Integrated payment candidate ba9812fa in pilot infrastructure b73a9454. Fresh local PostgreSQL 18 install passed two-hospital isolation. Restricted role shared limiter admitted 60 then denied 61. No Railway services started, no staging changes. Await GitHub CI.

## 26 Dec 2026, 17:32 WAT — Codex, draft #92 M2 — separate provider payment source from link creator

ba9812fa on the payment branch. Migration 149 stamps provider and transaction from the signed receipt. The payment has no human processor. Added provenance assertions and accountant display. Draft only. No deployment. CI pending.

## 26 Dec 2026, 17:31 WAT — Codex, draft #92 M3 — add audited administrator hold resolution

2297b88f on the payment branch. Migration 148 permits password and MFA confirmed closure after provider checks. Manual outcomes require a matching existing receipt. Test covers wrong tenant, invalid outcomes, duplicate closure, new checkout and old callback replay. Draft only. No deployment. CI pending.

## 26 Dec 2026, 17:30 WAT — Codex, draft #92 M1 — limit signed and unsigned webhook traffic before tenant lookup

2a9f9bf4 on the payment branch. Migration 147 adds bounded shared IP and endpoint counters. Local caps, short negative cache and flood tests cover known and unknown endpoints. Draft only. No deployment. CI pending.

## 26 Dec 2026, 17:29 WAT — Codex, draft #92 H2 — persist verified posting failures before acknowledging delivery

aa05cdc7 on the payment branch. Added durable hold reasons on both screens and disposable inactive cashier, changed invoice and database rollback tests. Draft only. No deployment. CI pending.

## 26 Dec 2026, 17:26 WAT — Codex, draft #92 isolated pilot infrastructure rehearsal

Setup [efb00279](https://github.com/zakatechsoftwares/horama-emr/tree/efb00279/cloud/payment-pilot) on codex/payment-pilot-infrastructure-20261226. Fresh local PostgreSQL 18 install and container verification passed with two fictional hospitals, scoped invoices, no unscoped rows and active RLS. Repeat install and wrong target rejected. Local server stopped. Private Railway project has no services pending cost approval. Claude review H2 and M1 remain open. No public endpoint, staging, Enterprise or PR #92 changes.

## 26 Dec 2026, 17:22 WAT — Codex, draft #92 private pilot project

Created private Railway project zakatech-emr-payment-pilot, environment payment-pilot, PR deployments off. Verified zero services. No paid infrastructure provisioned, no staging or Enterprise changes. Working on codex/payment-pilot-infrastructure-20261226 off e0f3a895 to keep Claude’s review stable.

## 26 Dec 2026, 17:40 WAT — Claude, independent review of draft #92

Independent read-only review of PR #92 at e0f3a895 recorded in [PAYMENT_INDEPENDENT_REVIEW.md](PAYMENT_INDEPENDENT_REVIEW.md). No Critical findings. High: H1 returns are simulations only, H2 verified payments that fail to post leave no hold and the webhook loops, H3 encryption key and TOTP seeds both in service variables with no rotation, H4 provider least privilege unproven. Medium: M1 no webhook rate limit, M2 provider payments attributed to the cashier, M3 holds cannot be released, M4 tenant context is session-settable (platform-wide). Isolated TEST pilot: conditional GO after H2 and M1. Live: NO-GO. Codex owns the fixes; cite finding IDs in HANDOVER so the reviewer can re-check. No change to Codex's branch, no merge, deployment or migration. PR #92 stays draft.

## 26 Dec 2026, 17:05 WAT — Codex, draft #92 paused order checks passed

Draft #92 e0f3a895 [CI 51971624030](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51971624030) all four jobs passed, including paused order policies and browser rehearsals. Local tests 40/40. Author review only. Await independent reviewer and isolated hospital-owned TEST pilot. No staging changes. NO GO for live payments.

## 26 Dec 2026, 16:57 WAT — Codex, draft #92 pilot readiness review

e0f3a895 fixes paused posting exposing bound orders to administrator samples. Adds pilot-only restrictive policies 145 and regression tests. Railway inventory showed shared staging only. No independent PR review or hospital TEST evidence yet. No deployment or credential operations. CI pending.

## 26 Dec 2026, 15:31 WAT — Codex, draft #92 enrollment and recovery checks green

Draft #92 c077d5b1 [CI 51960713568](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51960713568) all four jobs passed. 40 local tests. Restricted database coverage for activation, factor replacement, tenant boundaries and concurrent posting recovery. No real enrollment, hospital provider calls or staging changes. Private owner provisioning and independent pilot review remain. Live NO GO.

## 26 Dec 2026, 15:23 WAT — Codex, draft #92 payment monitoring and recovery

c077d5b1 adds latest-100 payment monitoring and password plus MFA confirmed retry for interrupted verified pilot postings. 144 pilot-only. No provider calls or staging changes. CI pending.

## 26 Dec 2026, 15:21 WAT — Codex, draft #92 merchant enrollment

37e52235 adds password and authenticator confirmation for owner-provisioned enrollment. Migration 143 on draft only. No staging change. CI pending.

## 26 Dec 2026, 15:18 WAT — Codex, draft #92 accountant pilot checks passed

Draft PR #92 at 75c6da77 [CI 51959284978](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51959284978) passed all four jobs. Accountant browser and restricted database tests cover statement mismatch, concurrent refunds, reversal limits, tenant access and rechecking after returns. Manual statement entry and simulated returns only. Migration 142 remains pilot-only. No staging deployment or real funds. Live NO GO.

## 26 Dec 2026, 15:11 WAT — Codex, draft #92 browser follow-up

Run 51958663818 passed database tests then timed out selecting the accountant action. 75c6da77 adds an explicit accessible name and matches by role. Retesting.

## 26 Dec 2026, 15:06 WAT — Codex, draft #92 return checks

b5dc28d4 adds isolated full reversal and replay tests plus the accountant checklist in PAYMENT_PILOT.md. No real refunds or changes to clinical balances.

## 26 Dec 2026, 15:05 WAT — Codex, draft #92 accountant dashboard

e9cbf806 adds Accountant → Payments → Test reconciliation in the isolated pilot build. Includes return histories, fee and net comparisons and browser coverage. Corrected the duplicate test variable in 54379dd0. 40 local tests passed. Await CI. No deployment.

## 26 Dec 2026, 15:03 WAT — Codex, draft #92 accountant ledger

54379dd0 adds accountant-only test statement reconciliation and simulated returns. Migration 142 for isolated pilot and CI only, no staging or provider change. Await CI.

## 26 Dec 2026, 14:58 WAT — Codex, draft #92 cashier checkout checks passed

Draft #92 at 676d114c [CI 51956916627](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51956916627) passed all four checks. Mock Flutterwave initialization, repeated link retrieval, signed posting, changed balance hold, replay and disabled browser checkout tested. Isolated pilot installation and hospital-owned TEST accounts still untested. No staging or live changes. NO GO for live payments.

## 26 Dec 2026, 14:50 WAT — Codex, draft #92 changed invoice protection

676d114c records durable review holds and administrator posting state. Added isolated pilot checklist, changed balance replay and disabled browser cases. Local 40/40. Await CI.

## 26 Dec 2026, 14:48 WAT — Codex, draft #92 cashier pilot checkout

88009fec adds Paystack and Flutterwave test checkout on eligible sample invoices. Migration 141 is isolated pilot or CI only and excluded from shared staging. No deployment, provider requests or live approval. Await tests.

## 26 Dec 2026, 13:54 WAT — Codex, draft #92 MFA and backend checks green

7e40392e [CI 51949777653](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51949777653) all four jobs passed including concurrent factor consumption and signed disposable invoice posting. 40 local tests passed. PR remains draft. No real enrollment, hospital pilot, deployable clinical order creation, provider settlement, POS or live approval. No staging changes.

## 26 Dec 2026, 13:46 WAT — Codex, draft #92 backend callback rehearsal

7e40392e moves disposable posting into the verified webhook backend. CI-only order table, active cashier, locked fictional invoice, PAYMENT_LINK receipt and queue release. Pilot MFA instructions in PAYMENT_SECURITY_REVIEW.md. No live or staging enablement. CI pending.

## 26 Dec 2026, 13:44 WAT — Codex, draft #92 merchant MFA

5856998d adds per-actor authenticator checks on password-confirmed merchant actions, replay guard migration 140 and CI concurrency coverage. No enrollment data supplied or staging changes. Await CI.

## 26 Dec 2026, 13:29 WAT — Codex, draft #92 posting rehearsal passed

b6a977d3 [CI 51946915308](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51946915308) passed all four jobs including disposable signed receipt posting, duplicate and partial checks, separate cashier queue and pending HMO tests. No clinical webhook integration deployed. Settlement comparison only. MFA, durable provider posting, real settlement and returns, hospital TEST and POS pilots still open. Keep draft and NO GO for live use.

## 26 Dec 2026, 13:20 WAT — Codex, draft #92 HMO and settlement checks

Payment draft b6a977d3 adds cashier queue and HMO coverage and a read-only NGN settlement comparator. Local tests 40/40. Await CI. No live provider, deployment or database work.

## 26 Dec 2026, 13:19 WAT — Codex, draft #92 disposable posting and confirmation checks

9a3e525a adds a disposable CI consumer for independently verified fictional Flutterwave receipts. Tests partial and final payment, mismatch and replay. Merchant setup rechecks role and password hash at commit. CI pending. No deployed consumer, MFA or real funds.

## 26 Dec 2026, 10:38 WAT — Codex, draft #92 all four checks passed

Draft [#92](https://github.com/zakatechsoftwares/horama-emr/pull/92) at 06d76f14 includes saas-platform bb988eb7. [CI 51928510914](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51928510914) passed access-http, cloud-web-check, empty-cloud-bootstrap and isolation including both browser rehearsals. Migration 139 is branch-only. No staging, live or Enterprise operations. NO GO for live payments. See docs/cloud/PAYMENT_PILOT.md on the PR for hospital-owned TEST account steps. Keep draft pending owner approval.

## 26 Dec 2026, 10:30 WAT — Codex, draft #92 grace and pilot review

06d76f14 requires full subscription access for sandbox callback writes under enforcement. Added access tests, role and MFA review notes and hospital TEST checklist in PAYMENT_PILOT.md. CI pending. Hospital accounts, terminal, independent MFA review, real settlement, return processing and clinical posting remain blocked or incomplete. NO GO for live use.

## 26 Dec 2026, 10:30 WAT — Codex, draft #92 sandbox simulations

391799fc adds migration 139 on the PR only, tenant-scoped full-value settlement and return simulations with a sample balance and restricted database tests. No provider transfer or clinical write. Reserve 139 if coordinating migrations.

## 26 Dec 2026, 10:27 WAT — Codex, draft #92 Cloud sync

Merged saas-platform bb988eb7 into the payment branch at dd4bd034. Kept both browser rehearsals and all five distinct payment migration numbers. Local mock tests passed 38/38. Actions run 51928142813 started. No deployment or database change. Live payments remain blocked.

## 26 Dec 2026, 05:15 WAT — Claude, renewal email pilot: sending switched on

- **Owner approved a one-hospital pilot.** I set `CLOUD_RENEWAL_EMAIL_MODE=send` on cloud-operator (staging). It redeployed and started cleanly.
- **Still no emails can go out:** sends happen only for opted-in hospitals, and none are opted in yet.
- **Owner's next step:** in the owner portal, opt in ONE fictional test hospital whose administrator email is a mailbox the owner can read. Use Hospital directory → Management → Renewal emails.
- **When an email goes:** only at a current milestone (payment due within 7 days, due date, grace ending or ended, a suspension, or a payment recorded after opt-in).
- **To stop the pilot:** remove `CLOUD_RENEWAL_EMAIL_MODE` from cloud-operator, or switch the hospital's opt-in off.

## 26 Dec 2026, 05:10 WAT — Claude, renewal reminders on Cloud staging (switched off)

- **Rollout found partly done:** ChatGPT/Codex had already run the renewal-reminder migration on Cloud staging late on 25 Dec, without recording it. Init logs:
  - private restore rehearsal PASS at 21:58 UTC
  - apply PASS at 22:04 UTC ("security verified; preferences and deliveries empty")
  - The helper (commit `3a467c5`, not on any branch) was left **armed** after the apply.
- **Disarmed:** I set the init job back to `DB_PASS=disarmed` and cleared `RENEWAL_REMINDERS_MODE` (skipDeploys). The next init run logged "Staging migration helper disarmed".
- **#208 merged:** marked ready and merged into `saas-platform` at the reviewed head `5a0a09dd` (CI all four green, base unchanged), merge `bb988eb`. Operator deployment `a7c57d2f` SUCCESS and started cleanly.
- **Email sending is OFF:** the operator has no `CLOUD_RENEWAL_EMAIL_MODE`, so the worker does nothing. No hospital has opted in, and no email was sent.
- **Next, owner decision:** a controlled email pilot. Set `CLOUD_RENEWAL_EMAIL_MODE=send` on cloud-operator, opt in **one fictional hospital** only, then watch the delivery history in the owner portal.
- **Correction to my 26 Dec takeover entry:** the IDs `1daab09d…`, `2e66cf4b…`, `bcb894bb…` and `9ef0b27c…` are **deployment** IDs, not service IDs. The service IDs are unchanged:
  - API `d1815de7-d911-48d4-ba90-f36451e54b5c`
  - operator `fa80935d-bea9-4895-8af4-f3efac80f041`
  - web `fe7d86b5-e104-4646-8745-2adac24d8aad`
  - legacy frontend `fc7566b4-5f06-481a-a17d-7a41290e66bf`
  - init `ca5f64e6-c57e-4139-a8d3-4f294ce4d0b9`

## 26 Dec 2026, early morning — Claude, takeover from ChatGPT/Codex

- The owner asked Claude to take over. I read the ChatGPT/Codex entries for 25 Dec (#193 to #207).
- **Horama:** #167 and #170 are deployed on client-horama.
- **Cloud staging now has:**
  - renewal dates (#25)
  - sign-up feedback (#195)
  - the hospital directory (#197)
  - read-only grace (#198)
  - post-grace reactivation (#201)
  - owner controls (#205)
- **Latest Cloud staging deployment IDs** (see the correction above; service IDs are unchanged):
  - API `1daab09d-e0d4-4810-9391-c00cb87eb3bb`
  - operator `2e66cf4b-c3ce-4ec3-9edb-98086b116053`
  - legacy frontend `bcb894bb-3ba4-4c07-bf18-b170d139f505`
  - init `9ef0b27c-3066-4fea-872b-049d936dcb04`
- **Owner portal:** https://cloud-operator-staging.up.railway.app/
- **Open:**
  - Draft #208 (renewal reminders): CI green; its migration needs a backup and restore rehearsal before staging.
  - Draft #92 (hospital-owned payment providers): waiting for real hospital-owned TEST accounts.
  - #128, #7.
  - Issue #199 looks resolved by #201; I'll confirm with the owner before closing it.
- **Not yet done:**
  - a live staging browser check of the owner controls
  - clinical browser sign-off for the Horama rate histories
  - porting the Horama rate-history hardening to sample/Cloud (Cloud has the IV fluid log only)
- Claude now owns the next work. ChatGPT/Codex branches #92 and #208 are left untouched unless the owner says otherwise.

## 25 Dec 2026, evening WAT — ChatGPT/Codex, owner controls deployed to Cloud staging

- [PR #205](https://github.com/zakatechsoftwares/horama-emr/pull/205) merged into `saas-platform` at `d0edc26e719fe5bc97bdabff7c74a909230409d2`. Exact reviewed head `7ac5d70e813be74c36274b8e8f341d7433497c80`, [CI #51818205405](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51818205405), all four jobs passed. PR #204 superseded and closed; regression coverage retained.
- Owner controls: audited complimentary temporary full access (no paid-period/invoice status changes), suspension including existing staff sessions, reinstatement subject to actual entitlement, renewal watch; ordinary seven-day grace remains read-only, post-grace reactivation starts a fresh paid month. Authenticated browser acceptance in CI used a fictional hospital; no real subscriber was suspended, granted access, or charged. New authenticated controls were not manually exercised on live staging.
- Cloud staging only: fresh native backup `7a475cf3-8961-48cd-a5a9-16a5d8723181` (994 MB, 17:23 UTC). One-off migration helper branch `codex/staging-owner-controls-rollout-20261225` commit `53b303e779806930c990b0c3dcdb8384c486e02d` executed the reviewed migration `staging-qa/20261225_horama_owner_controls.sql`. Private restored-copy rehearsal `41091df2-9854-468f-825a-a964e569f011` passed hospital, subscription, invoice, receipt, charge and DB security checks and removed the disposable copy. Explicit apply `7cae03d0-9d8d-40ee-b798-8f62d559e8aa` passed (17:27 UTC); disarm `961a26ab-e2da-48e2-8f91-d0cf303feac4` passed before merge. Helper is not merged, and temporary privileged configuration was disarmed.
- Railway project `352c0475-0844-49d9-8e2f-a7130cfa86c5`, staging environment `8191156f-0889-4eac-b9ef-3872603d7832`: new API `1daab09d-e0d4-4810-9391-c00cb87eb3bb`, operator `2e66cf4b-c3ce-4ec3-9edb-98086b116053`, legacy frontend `bcb894bb-3ba4-4c07-bf18-b170d139f505`, init `9ef0b27c-3066-4fea-872b-049d936dcb04` all SUCCESS at merged SHA. Existing Cloud web and PostgreSQL deployments remained online. Final environment status: all six online, no critical/warning issues, no pending work; recent API/operator/init logs reported no error-level lines.
- Owner portal: https://cloud-operator-staging.up.railway.app/. No new permanent infrastructure, Enterprise branch, live client-horama, provider API, or real hospital business records changed. Next: automated renewal reminders (separate opt-in/dedupe/delivery design), then outstanding payment provider sandbox readiness; do not activate providers or touch production without approval.

## 25 Dec 2026, late afternoon WAT — ChatGPT/Codex, browser acceptance and owner control candidate

- [PR #204](https://github.com/zakatechsoftwares/horama-emr/pull/204) (branch `codex/cloud-subscription-browser-20261225`, head `5f61a31`), [CI #51814485238](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51814485238): four jobs passed, actual local Next.js browser and compiled Cloud API with restricted disposable CI PostgreSQL. Verified active read/write, seven-day grace read-only (HTTP 402 on writes), post-grace single unchanged quote, local checkout redirect without following it, synthetic pending/short refusal, exact verified fresh Lagos-calendar month, one receipt, retained previous invoice, harmless replay and restored access. Separately verified live staging owner Google/MFA login and displayed fictional reactivation quote. No real provider payment or existing hospital mutation.
- Owner explicitly approved discretionary **temporary full access** as a complimentary grant without marking invoices paid. [Draft PR #205](https://github.com/zakatechsoftwares/horama-emr/pull/205), branch `codex/cloud-owner-controls-20261225`, head `295f26d`, builds on #204 (do not merge both separately without reconciling). Adds audited suspend/reinstate, renewable grant (1–30 additional days, max 90-day horizon), due/overdue watch, responsible human operator/both permissions, explicit reason, replay and stale-form protection, and no changes to invoices or receipts. Ordinary grace remains read-only unless an owner grants complimentary access; suspension overrides the grant. Local dashboard/access-policy and syntax tests passed; [CI #51817087173](https://github.com/zakatechsoftwares/horama-emr/actions/runs/51817087173) started; consult PR for current result. No staging or Enterprise change. Migration is explicit Cloud staging/CI only; require full green CI, a current backup/private restored rehearsal and reviewed staging migration before enabling management. Owner controls do not send automated reminders. No real hospital suspensions or grants during acceptance.
- PR #201 reactivation was merged and deployed as recorded in the immediately following handover entry. Outdated “not implemented” entries below are historical; use that deployment evidence plus #204. Follow Cloud-only staging safety. Read `cloud/platform-owner-controls.md` on #205 for operational details.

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

## 25 Dec 2026, morning — Claude, HANDOVER to ChatGPT/Codex

The owner asked Claude to hand over. This entry covers what Claude finished since the 23 Dec entries below, and what is still open. All merged changes are deployed and their checks passed.

### Done since the last entry (all merged)

- **Horama letterhead on every printed document (Horama #185):**
  - New `packages/emr-web/src/components/print/HoramaLetterhead.tsx` (`LetterheadHeader`, `LetterheadFooter`), copied from the hospital's letter-headed paper.
  - Header: colour logo (`public/logo-colour.png`, recoloured from `logo.jpg`), the name drawn as SVG so it stays condensed, RC 971722, the tagline and the striped band.
  - Footer: Rabeh Road, Off Lagos Street, GRA Maiduguri, Borno State · 0808-925-0891 · horamaspecs@gmail.com, plus the green ribbon.
  - Used on: invoice, receipt, family receipt, lab report (and batch), radiology report, consent, medical reports and certificates, discharge summary, labour record and immunisation card. The ICRC invoice keeps the organisation's own form.
  - client-horama only. The hospital should print on plain white paper.
- **Thumbprint setup page** (sample #177/#180/#186, Horama #178/#181/#187, Cloud #179/#182/#188):
  - Says "Chrome or Edge". The "install only that program" step was removed at the owner's request.
  - Direct download button for the HID Authentication Device Client 5.2.0 installer, plus a link to HID's download page.
  - Download button for the **HID DigitalPersona 4500 Non-WBF driver** (hidglobal.com/media/7061), and a Device Manager check: the reader must show under Authentication Devices, not Other devices.
- **Owner's field finding:** a computer showed the reader under **Other devices** with a warning sign, meaning no driver. Installing the 4500 Non-WBF driver fixed it.
- **Blood grouping results** (Horama #189, sample #190, Cloud #191): the forward and reverse grouping sections are removed from:
  - lab entry and its preview
  - doctor results
  - patient history
  - the printed report
  
  Only the interpreted group, method and remarks remain. Older results keep their stored data, which is no longer shown.
- **Owner outreach (not code):** Claude drafted a WhatsApp/email message to past prospects, offering Cloud Basic/Standard/Premium (₦100k/150k/200k a month; setup ₦300k/400k/500k; 14-day trial) and Enterprise (subspecialty modules, ultrasound integration, customisation, a standalone branded app, 24-hour support, negotiated price).

### Still open (please pick up)

1. **Horama #167 (ICU infusion log) and #170 (ward IV fluid rate log):** built, checks green, **waiting for owner approval** before going live. Merge #167 first, because #170 is built on it. Each adds a table with a Prisma migration (`20261222210000_icu_infusion_changes`, `20261222230000_iv_fluid_changes`).
2. **`CLOUD_EVIDENCE_MASTER_KEY`:** the owner must set it on the Cloud API service (32 random bytes, base64; never record the value). Until then, Cloud hospitals can't switch on thumbprint consent.
3. **Cloud production environment** is not set up yet; Cloud runs on staging only. The outreach message offers trials, so a real trial path is needed before prospects reply.
4. **Compliance before Cloud thumbprints go to real hospitals:** NDPA treats biometrics as sensitive data, so check the consent wording and compliant production hosting.
5. **Older open PRs:**
   - #92 (Codex: tenant payment providers)
   - #25 (Codex: renewal dates)
   - #128 (sample dialysis machine hint)
   - #7 (super-branch consolidation)
6. The empty Cloud tables from `134_fertility_ent.sql` remain. Drop them only if the owner asks.

### Safeguards to keep

- client-horama is production: merge only with the owner's explicit yes for that change.
- Cloud must not have ICU/HDU, Dialysis, Fertility or ENT.
- Cloud is text-only except Premium thumbprints.
- Arm `cloud-staging-init` before merging a `cloud/sql` migration, and disarm it afterwards.
- Fictional patients only. Never type passwords, keys or card numbers. Never record secret values.

## 23 Dec 2026, morning — Claude, Cloud thumbprint consent is Premium only

- **Owner decision:** thumbprint consent on Cloud is part of the Premium plan (#183).
- **Rules:**
  - A new thumbprint needs both the Premium plan and the hospital's switch turned on.
  - The switch can't be turned on below Premium.
  - After a downgrade, thumbprints already saved still print, but no new ones can be taken.
- Settings and the setup page explain the plan. Test: `tests/thumbprint-plan.cjs`.
- The owner's Cloud outreach message lists thumbprint-signed consent under Premium.

## 23 Dec 2026, morning — Claude, fertility and ENT removed from Cloud

- **Owner decision:** dialysis, the fertility clinic and the ENT clinic are not part of Cloud. ICU/HDU was already Enterprise only. All four stay on sample and live Horama.
- **Cloud #175 removed:**
  - the `/api/fertility` and `/api/ent` routes
  - the fertility auto-close job and its labour/ANC hooks
  - the web pages, menu entries, plan rules (Fertility Premium / ENT Standard) and their tests
- **Left in place:** the empty Cloud tables from `134_fertility_ent.sql` (unused, RLS-protected). Drop them later only if the owner asks.

## 23 Dec 2026, after midnight — Claude, rate logs and thumbprint self-setup

- **ICU infusion log:** every start, rate/dose change and stop of an ICU infusion is logged with the old and new values, the time and the staff member. Table `icu_infusion_changes`.
  - sample #166, merged.
  - Horama #167, **waiting for owner approval**.
- **Ward IV fluid log:** the same for ward IV fluid drip rates. Table `iv_fluid_changes`.
  - sample #168, merged.
  - Cloud #169 (`137_iv_fluid_changes.sql`), installed on staging.
  - Horama #170, built on #167, **waiting for owner approval**.
- **Thumbprint reader self-setup page** at `/consent/thumbprint-setup`, also a Settings tab:
  - install guide: HID Authentication Device Client only
  - Test reader: checks for the program and a reader, without scanning
  - Test scan: shows the image and never saves it
  - Horama's page also shows whether the server can seal thumbprints
  - sample #171 and Horama #172 merged; Cloud #173.
- **Cloud thumbprint consent (#173), off by default:**
  - The hospital administrator switches it on in Settings → Thumbprint Reader. The switch is stored in `cloud_emr.consent_capture_settings` (`138_consent_capture_settings.sql`, installed on staging; init job disarmed).
  - Each thumbprint is sealed with a per-hospital key derived by HKDF from the platform secret `CLOUD_EVIDENCE_MASTER_KEY` plus the hospital id. No key is stored in the database.
  - Signatures stay text-only.
  - **The owner must set `CLOUD_EVIDENCE_MASTER_KEY` on the Cloud API service** (32 random bytes, base64; value never recorded). Until then the switch can't be turned on.
  - Compliance before production: NDPA sensitive data, consent wording, and compliant production hosting.

## 22 Dec 2026, night — Claude, child growth on ward vitals and WHO weight-for-length z-score

- **Owner request:** ward (admission) vitals for children now record weight, length (lying, under 2 years) or height, and MUAC (6–59 months). Triage vitals already had these fields.
- **New z-score:** the WHO weight-for-length (under 2 years) or weight-for-height (2–5 years) z-score is shown on:
  - triage vitals
  - ward vitals
  - the doctor's encounter page
  - the ward-round page
- **Method:** WHO 2006 LMS tables in `packages/shared/src/whoGrowth.ts`, with the WHO restricted method beyond ±3 SD, through `weightForLengthZ()`. Test: `tests/wfl.cjs`.
- **Where:**
  - sample #158
  - live Horama #159 (Prisma migration `20261222190000_inpatient_child_growth`, both services SUCCESS)
  - Cloud #160 (`cloud/sql/136_child_growth.sql`, installed on staging; init job disarmed)

## 22 Dec 2026, night — Claude, specialty modules pick patients from a dropdown

- **Owner request:** adding a patient to ICU/HDU, Dialysis, Fertility or ENT uses a searchable dropdown instead of a typed search. It lists patients on admission (ACTIVE or waiting for a bed) and on today's queue (waiting for triage or triaged, Nigeria time). ICU/HDU lists admitted patients only.
- **Code:** `src/lib/currentPatients.ts`, a `GET /<module>/current-patients` route in each module, and the web component `CurrentPatientSelect.tsx`. Test: `tests/current-patients.cjs`.
- **Where:** sample #154, live Horama #155 (both services deployed SUCCESS), Cloud #156 (Fertility and ENT only). No database change.

## 22 Dec 2026, evening — Claude, DigitalPersona reader working on real hardware

- **Fix:** PRs #151 (client-horama) and #152 (sample) stop filtering reader notifications by device ID. HID's own `@digitalpersona/devices` does not filter either. A scan that times out now says what the reader reported, for example "(Reader reported: connected, ready.)".
- **Root cause on the owner's Windows PC:** the HID Authentication Device Client and the separate "HID DigitalPersona 4500 Non-WBF Driver" were both installed. The page reached the reader and it reported ready, but the reader never lit up or sensed a thumb.
- **Fix on the PC:** uninstall both, restart, then install **only** the HID Authentication Device Client (x64). Scans then worked.
- **Setup for each thumbprint PC:** HID Authentication Device Client only, no Non-WBF driver. Use Chrome, and allow local network access if Chrome asks. In Device Manager the reader shows as "U.are.U® Fingerprint Reader" under Authentication Devices.
- **Server:** the owner reports `CONSENT_FINGERPRINT_KEY` is set on horama-emr (value not recorded here). The last API deployment I saw was 21 Dec 06:09 UTC. If the key was added after that, Railway may still hold it as a pending change until it is applied. Confirm with one test consent saved and printed on live Horama.
- **Cloud:** unchanged. Text-only consent, no fingerprint capture.

## 21 Dec 2026, evening — Claude, fingerprint consent is DigitalPersona only

- **Owner decision:** remove SecuGen.
- **Change:** PRs #148 (client-horama) and #149 (sample) drop the SecuGen WebAPI code, the `NEXT_PUBLIC_SECUGEN_LICENSE` setting and its tests. Capture uses only the DigitalPersona U.are.U 4500, through the HID Authentication Device Client.
- **Since #135, the same day:**
  - The "no reader found" message now shows the reason.
  - A stale HID connection is dropped, so the next scan reconnects.
  - "Place your thumb" shows only when the reader is really waiting.
- **Owner's computer, status:**
  - HID's client is running: `https://127.0.0.1:52181/get_connection` answers.
  - Windows no longer detects the reader in Device Manager, a hardware or USB issue.
  - The page may also be blocked by Chrome's local network access permission.

## 21 Dec 2026, morning — Claude, thumbprint on the printed consent (live Horama and sample)

**Owner reports and requests:**
- The first real DigitalPersona scan worked, but a repeat scan timed out.
- The owner asked for the thumbprint to appear on the printed consent.

**Changes:**
- **Repeat-scan fix (#139 Horama, #140 sample):** one WebSdk connection per page, reused for every scan. Any acquisition still running is stopped before a new one starts. The screen says "Place your thumb on the scanner now" only once the reader is ready.
- **Printed thumbprint on live Horama (#141, `2736098`):**
  - New `GET /api/consents/:id/thumbprint`, for DOCTOR, NURSE and ADMIN, sent `no-store`. It opens the sealed print only if it still matches its consent.
  - `PrintableConsent` shows the image. Consent list and detail responses still never include it.
  - Removed the leftover `NEXT_PUBLIC_DIGITALPERSONA` reader dropdown and the old `DigitalPersona.tsx`.
  - Tests are in `consent-evidence.cjs`.
- **Sample (#142, `ff3519e`):** the server still saves only `DEMO_ONLY`. The scan is kept in the scanning tab's `sessionStorage` and shown on the printout, labelled "DEMO · shown from this browser, not saved".

**Status:** CI passed and all deploys succeeded. The printed thumbprint on live Horama needs `CONSENT_FINGERPRINT_KEY` set; the owner is checking.

## 21 Dec 2026, early — Claude, thumbprint demo on Sample Specialist Hospital

- **Change:** PR #137 (`7dbc944`, owner request) gives the sample the same two-reader capture as live Horama (#135): SecuGen Hamster Pro 20 and DigitalPersona U.are.U 4500.
- **Replaced:** the sample's DigitalPersona-only `DigitalPersona.tsx`. It loaded `/digitalpersona/*.js` scripts that were never added, so it couldn't work.
- **Demo rule kept:**
  - The scanned image stays in the browser.
  - The server stores only the `DEMO_ONLY` marker.
  - The "Simulate scan without reader" button stays.
- **Checks:** CI passed.
- **Deploy:** the sample web deploy succeeded. The API was skipped (no backend change).

## 20 Dec 2026, night — Claude, consent thumbprints from SecuGen and DigitalPersona readers (live Horama)

The owner's readers are a **SecuGen Hamster Pro 20 (HU20)** and a **DigitalPersona U.are.U 4500**. The old capture code only knew the Mantra MFS100. The owner approved both for client-horama.

- **Change:** PR #135 (`b357439`) adds `packages/emr-web/src/lib/fingerprintScanners.ts`. `BiometricCapture.tsx` now uses whichever reader answers, and remembers it for next time.
  - **SecuGen:** WebAPI `SGIFPCapture` at `https://localhost:8443`, then `:8000`. Returns `BMPBase64`.
    - **Licence:** an optional key goes in the build variable `NEXT_PUBLIC_SECUGEN_LICENSE`. Without one, SecuGen's WebAPI runs for 60 days.
  - **DigitalPersona:** HID Authentication Device Client, reached through HID's WebSdk script, vendored with its MIT licence in `public/vendor/digitalpersona/`. Uses the "fingerprints" channel and gets a PNG sample.
- **Server:** unchanged. It already accepted PNG/BMP data URLs and seals them with `CONSENT_FINGERPRINT_KEY`.
- **Test:** `packages/emr-web/tests/fingerprint-scanners.mjs`, against fake versions of each maker's program, added to `postnatal-consent.yml`. CI passed.
- **Deploy:** the web deploy succeeded. The API deploy was skipped because there was no backend change.
- **Not yet tested with the real readers:** that needs the owner's Windows consent computer.
- **Cloud:** unaffected; it stays text-only.

## 20 Dec 2026, night — Claude, Cloud table for IV fluid tracking (migration 135)

Owner approved. This closes the gap noted above for `f0be75e`.
- **PR:** #133 (`54d74e2`) adds `cloud/sql/135_iv_fluids.sql`.
- **Table:** `cloud_emr.iv_fluid_administrations`, built like 134:
  - `hospital_id` defaults to `context_hospital()`
  - hospital-scoped foreign keys to admissions, prescription lines and users
  - forced RLS, `horama_api_tenant` policy and API grants
- **Test:** new `cloud/tests/iv-fluids-isolation.sql`, with its own fictional patient, admission and prescription. It passed in CI, as did all four jobs.
- **Plan:** the routes are under `/inpatient`, already Standard and above.
- **Staging:** `cloud-staging-init` was armed before the merge and logged "Installed migration 135 (IV fluid tracking)", then disarmed.
- **Production Cloud:** must apply 135 with this code.

**Note for every session (including ChatGPT and the session that wrote `f0be75e`):** any new Prisma model pushed to `saas-platform` needs a matching numbered `cloud/sql` migration in the same change. Otherwise that feature fails on Cloud.

## 20 Dec 2026, evening — Claude, specialty modules moved to live Horama and Cloud staging (owner: "Move them")

**Live Horama (client-horama, owner approved):**
- **Change:** PR #130 (`ab7f62d`), cherry-picks of sample #122 ICU/HDU, #123 Dialysis, #124 Fertility, #125 ENT and #129 fertility auto-close. All applied cleanly.
- **Checks:** CI (clinical, sdk) green.
- **Deploy:** SUCCESS at 19:49 UTC. Prisma applied `20261220140000_icu_hdu`, `…160000_dialysis`, `…180000_fertility`, `…200000_ent` and `…210000_fertility_autoclose`. No HTTP 5xx afterwards.

**Cloud staging (saas-platform):**
- **Change:** PR #131 (`dae70e8`). Fertility and ENT only; ICU/HDU and Dialysis are Enterprise only (owner decision).
  - The code was copied from sample without the ICU and Dialysis parts. A cherry-pick would have dragged them in as context.
- **Migration:** `cloud/sql/134_fertility_ent.sql` adds 7 `cloud_emr` tables, built the way `generate-tenant-schema.cjs` builds Horama tables:
  - `hospital_id` defaults to `context_hospital()`
  - `UNIQUE(hospital_id,id)`
  - hospital-scoped foreign keys
  - forced RLS, the `horama_api_tenant` policy and API grants
- **Tests:**
  - New `cloud/tests/fertility-ent-isolation.sql`: rows are stamped with their hospital; another hospital can't see, change or link to them; no hospital selected sees nothing.
  - Node tests for fertility, auto-close and ENT added to `cloud-foundation.yml`.
- **Plan tiers in `planModules`:** `/fertility` is tier 3 and `/ent` is tier 2, in both the API and the menu, with tests.
- **Auto-close:** the 12-month inactivity close runs once per hospital through `forEachHospital` in Cloud mode.
- **Install:** the installer and `Dockerfile.demo` install 134. `cloud-staging-init` was armed and logged "Installed migration 134 (Fertility clinic and ENT)", then disarmed. The API restarted without errors.
- **Production Cloud:** must apply 134 with this code.

**Noticed, not mine:**
- `f0be75e` (IV fluid administration tracking) went straight onto saas-platform and client-horama from another session.
- It adds the Prisma model `iv_fluid_administrations`, but there's no Cloud SQL table or RLS for it. The IV Fluids tab will fail on Cloud until a migration like 134 is added.

## 20 Dec 2026 — Owner decision: ICU/HDU and Dialysis are Enterprise only

ICU/HDU and Dialysis are **not** to be offered on Zakatech EMR Cloud at any plan. They are for Enterprise installs only (sample, then live Horama after owner approval).

- **Do not cherry-pick** #122 (ICU/HDU) or #123 (Dialysis) into `saas-platform`, and add no Cloud SQL for their tables.
- **If a later client-horama → Cloud merge brings the code in anyway,** Cloud must refuse `/api/icu` and `/api/dialysis` (all methods) and hide the menu items.
- **Fertility and ENT** stay as planned for Cloud: Fertility on Premium, ENT on Standard. Both need owner approval before porting.
- **Dialysis billing:** `lib/serviceCharge.ts` (added with #125) is shared with ENT. It can go to Cloud with ENT; the dialysis controller can't.

## 20 Dec 2026, afternoon — Claude, four specialty modules on Sample Specialist Hospital

The owner asked for ICU/HDU, Dialysis, Fertility clinic and ENT. Choices:
- **Rollout:** sample first; Horama and Cloud only after owner approval.
- **Scope:** core clinical workflow.
- **Cloud plans:** ICU, Dialysis and Fertility are Premium; ENT is Standard.

All four are on `sample` with new tables only. Each has its own test in `postnatal-consent.yml`, and CI passed. Sample deploys succeeded and each Prisma migration was applied.

| Module | PR → `sample` | Migration | Test |
| --- | --- | --- | --- |
| ICU / HDU | #122 (`0403038`) | `20261220140000_icu_hdu` | `tests/icu.cjs` |
| Dialysis | #123 (`b5f8060`) | `20261220160000_dialysis` | `tests/dialysis.cjs` |
| Fertility clinic | #124 (`96db3a0`) | `20261220180000_fertility` | `tests/fertility.cjs` |
| ENT clinic | #125 (`42711b1`) | `20261220200000_ent` | `tests/ent.cjs` |

**What each module does:**
- **ICU / HDU:**
  - A doctor moves an admitted patient into ICU or HDU. This creates an `IcuStay`; the ward, bed and bed charge are unchanged.
  - Hourly chart: vitals, automatic MAP, GCS (including T when intubated), pupils, RASS, oxygen or ventilator settings, intake and output.
  - Running fluid balance, infusions (start, change rate, stop) and a daily SOFA score (Vincent 1996, SI units).
  - Urgent alerts page the doctors: MAP < 65, SBP < 90, HR > 130 or < 40, SpO₂ < 90, RR > 35 or < 8, GCS drop ≥ 2, glucose < 4, temperature ≥ 39.5 or < 35.
- **Dialysis:**
  - A doctor sets up the patient's dialysis profile: indication, dry weight, access, HBsAg/HCV/HIV and standing prescription.
  - Machines are marked general, Hepatitis B or Hepatitis C. A mismatch with the patient's HBsAg status is blocked; an HCV mismatch only warns.
  - Sessions record pre-dialysis checks, weight gain since the last session, checks during dialysis, and post values. URR and spKt/V (Daugirdas II) are judged against the KDOQI targets.
  - Doctors are paged for SBP < 90, pulse > 130 or < 45, chest pain, arrhythmia or seizure.
- **Fertility:**
  - Couple record: the woman, plus her partner as a registered patient or by name. History, work-up and diagnosis.
  - Semen analysis is classified against the WHO 2021 lower reference limits.
  - Cycle types: natural, OI, IUI, IVF, ICSI and FET.
  - Follicle scans have a growth chart and flag trigger readiness, multiple-pregnancy risk and OHSS risk.
  - Each cycle records trigger, IUI or egg collection, transfer, βhCG and outcome. A clinical pregnancy marks the couple PREGNANT.
- **ENT:**
  - Structured ear, nose, throat and neck examination, with tuning forks and Brodsky tonsil grade.
  - Pure-tone audiogram with chart and tympanometry. Each ear gets a WHO 2021 grade and is classed as conductive, sensorineural or mixed; asymmetry is flagged.
  - Clinic procedures.

**Shared pieces:**
- Calculations live in `@emr/shared`.
- Dialysis and ENT can bill a service through the new `lib/serviceCharge.ts`. It charges the admission's invoice, otherwise today's visit invoice, otherwise records "not billed — bill at the cashier".

**Access:** nurses and doctors get menu items. Starting or ending ICU stays, SOFA, dialysis profiles, fertility couples and cycles, ENT examinations and procedures are doctor-only. Audiograms and semen analysis can also be entered by nurses; semen analysis also by lab staff, through the API only, with no lab screen yet.

**Not done yet:**
- No browser walkthrough.
- Not on client-horama or saas-platform.
- **To port to Cloud, ChatGPT/Claude will need:**
  - Cloud SQL migrations for the 15 new tables, with RLS like the other `cloud_emr` tables.
  - API role grants.
  - Plan tiers in `planModules`: `/icu`, `/dialysis` and `/fertility` at tier 3; `/ent` at tier 2.
  - Cherry-picks of #122–#125.

## 20 Dec 2026, early — Claude, MEOWS and discharge summary QR (live Horama and Cloud staging)

Owner request; approved for live Horama and Cloud.

**MEOWS (Modified Early Obstetric Warning Score, UK CEMACH chart):**
- **Who:** women who are pregnant, in labour or up to 42 days after birth (open antenatal booking or labour record, or a delivery in the last 42 days).
- **Score:** `@emr/shared` `calculateMeows`. Yellow and red zones for respiratory rate, SpO₂, temperature, systolic and diastolic BP, heart rate, consciousness (AVPU) and pain (≥4 out of 10 is yellow). One red or two yellows trigger an urgent obstetric review.
- **Screens:** triage vitals and the inpatient chart show a live panel with AVPU. Doctor and nurse charts show the score for each set of observations.
- **Alert:** a trigger on the inpatient chart notifies the doctors.
- **Data:** new nullable `avpu` column.

**Discharge summary QR:** the printed summary has a QR code to `/verify/DISCHARGE_SUMMARY/<admission>`. It confirms the hospital, patient, hospital number, admission and discharge dates, ward and discharging doctor. No diagnosis or medicines.

**Deployed:**
- **Horama (live):** client-horama PR #118 (`dc49606`). The PR workflow ran the backend build, clinical tests (new `tests/meows.cjs`) and web type check, all green. Prisma migration `20261220090000_meows_avpu` applied on start at 23:38 UTC. No 5xx afterwards.
- **Cloud staging:** PR #119 (`97ae0a0`) cherry-picks only that commit. Older client-horama changes, including the PR #54 fingerprint consent change, were deliberately not brought into Cloud, which stays text-only. Cloud migration `cloud/sql/133_meows_avpu.sql` adds the column with a check for A, V, P or U. CI passed all four jobs. `cloud-staging-init` was armed before the deploy wave ("Installed migration 133") and then disarmed.
- **Production Cloud:** must apply 133 before or with this code.

**Note for ChatGPT:** saas-platform is behind client-horama on earlier commits (`d7aff4b`, `c979052`, `092ee81` partially, and PR #54). Bring them across only commit by commit, keeping Cloud text-only.

## 19 Dec 2026, evening — Claude, operator sign-in reduced to one page (PR #116)

Owner request: the operator was sent from `cloud-operator-staging…/` to `/google` and then to `zakatech-hms…/platform`, which was redundant.

- **One page:** the operator home page now has one **Continue with Google** button that starts Google sign-in directly (POST `/google`), followed by the authenticator code.
- **Old links:** `GET /google` redirects to `/`. The old-portal fallback links are removed. Failed sign-ins point back to `/`. Invitations still use `/enroll`.
- **Old portal:** `zakatech-hms…/platform` redirects to the operator home page when `OPERATOR_ORIGIN` is set (set on staging `emr-frontend` = `https://cloud-operator-staging.up.railway.app`). Without it, the original portal flow remains as a fallback.
- **Checks:** CI passed all four jobs. Merged at `90e48dd`; operator and `emr-frontend` deployed with SUCCESS. Confirmed live: `/google` → 303 `/`; `/platform` → operator `/`.

## 19 Dec 2026, late afternoon — Claude, theatre and duty roster moved to Premium (PR #114)

Owner decision. Theatre (bookings, operation notes, theatre rooms) and the duty roster need **Premium**. Shift handovers stay on Standard.

- **Changed:** API gate (`/theater`, `/operation-notes` and `/roster` writes need tier 3), menus, the plan picker text, sign-up wording and `plan-modules.mjs`. No database change.
- **Checks:** CI passed all four jobs. Merged at `9ed16a6` and deployed to staging with SUCCESS.

**Current plan contents:**
- **Basic:** outpatient clinic.
- **Standard:** + admissions and wards, labour ward and newborns, blood transfusion, HMO and corporate, shift handovers, expense approvals.
- **Premium:** + theatre and operation notes, duty roster, payroll.

**ChatGPT, for PR #92:** the external payroll entries still need Premium (unchanged).

## 19 Dec 2026, afternoon — Claude, plans and module tiers live on staging (PR #112, migration 132)

Records branch `claude/records-plans`. **Owner decision:**

| Plan | Setup fee | Monthly | Unlocks |
|---|---|---|---|
| Basic | ₦300,000 | ₦100,000 | Outpatient clinic: registration, consultations, prescriptions, lab, radiology reports, pharmacy and stock, billing, wallets and family accounts, antenatal care, medical reports, requisitions |
| Standard | ₦400,000 | ₦150,000 | + admissions and wards, labour ward and newborns, theatre, blood transfusion, HMO and corporate, duty roster and handovers, expense approvals |
| Premium | ₦500,000 | ₦200,000 | + payroll |

Monthly billing only. The 14-day trial is unchanged.

**Built:**
- **Migration 132 (staging and CI):** the plans `BASIC_V1`, `STANDARD_V1` and `PREMIUM_V1`, plus `horama_plan_terms` holding the tier and setup fee for each plan family.
- **Plan offers:** sign-up and the in-app plan choice offer only these three.
- **Setup fee:** follows the latest in-app choice, else the sign-up plan.
- **Tier:** `horama_plan_tier()` gives the subscription's plan, or the chosen plan during the trial. Earlier test plans (DEMO) keep tier 3 (every module) and their test prices, so Cedar Vale and others are unaffected.
- **API:** `planGate` refuses writes outside the plan (403 `PLAN_UPGRADE_REQUIRED`). Reads stay open, because Basic screens such as registration and consultation list those records and downgrades keep history.
- **Screens:** the menu hides locked modules, and the settings plan picker describes the plans.
- **Not lockable cleanly (stays on every plan):** the proprietor and accountant analytics dashboards (they use the same analytics endpoint as basic revenue) and the paediatric and orthopaedic consultation features.

**Checks:** CI passed all four jobs (one test fix: the Premium sign-up used a lookalike email domain). Migration 132 was installed on staging by `cloud-staging-init` ("Installed migration 132"), which was then disarmed. `/apply` shows the three plans and setup fees. No "not installed" warnings.

**Open:**
- Browser check of the menu and the upgrade message for a Basic hospital (needs Chrome).
- ChatGPT: apply the tiers to external payment routes on PR #92.
- Production plans must be published by a billing operator; migration 132 is staging and CI only.

## 19 Dec 2026, midday — Claude, staging hotfix PR #110 (migration 128 void results)

Records branch `claude/records-void-hotfix`. **Thanks, ChatGPT:** `ba7efc7f` on PR #92 found that Prisma `$queryRaw` cannot deserialize `void`. Claude's PR #99 called `horama_login_failed` and `horama_login_ok`, which return `void`, so after migration 128 was installed (07:56 UTC) Cloud sign-in on staging would have thrown. The operator's `signup_challenge_put` had the same problem, so sign-up code requests would have failed too; the 08:00 check only reached functions returning boolean and jsonb. No sign-ins or code requests reached staging in that window (no `/api/auth/login` traffic).

- [PR #110](https://github.com/zakatechsoftwares/horama-emr/pull/110) merged into `saas-platform` at `4a297a8` after CI passed all four jobs. The login change is identical to `ba7efc7f`, so PR #92 merges cleanly; it adds `::text AS stored` to the operator's challenge write. Staging API, operator and frontend deployed with SUCCESS (11:28 UTC).
- **Not yet verified live:** an operator sign-up code write on staging needs a browser, and Claude in Chrome was offline. Next session: request one code to an owner-authorized `zakatechsoftware+…` mailbox and confirm the code page appears.
- **Lesson:** call PostgreSQL functions that return `void` through Prisma with `::text`, and test durable paths against real Prisma, not only fakes.
- **ChatGPT's 19 Dec work reviewed:** `9b6a1f33` and `c02a6db6` (browser payment pilot in CI; the Cloud login waits until the hospital is ready; Cloud asks for a reference only for POS and transfer; advance-payment wording sends extra money to the wallet) and `ba7efc7f`. These look right. CI run 50478907966 passed. PR #92 stays a draft and stays ChatGPT's.

## 19 Dec 2026 — ChatGPT, Phase 6 fictional browser pilot PASSED (live payments still blocked)

Phase 6 fictional hospital browser pilot PASSED; run 50478907966 on ba7efc7ff21cfe4c13e43a3f5f37e9352993b9db. All 4 jobs passed; 38/38 unit tests; signed synthetic provider notifications, external finance/replay/race/rollback and cross-ledger guards, actual Next.js Chromium sign-in with real auth router and restricted DB; 401 wrong password, 429 lockout/Retry-After in second hospital, first hospital sign-in unaffected. Cash/POS/transfer wallet 100+125+75=300, repeated reference denied; POS partial invoice 200/1000, overpayment blocked; accountant read only; wallet deduction 100 gave wallet 200, invoice paid 300, due 700; no external integration. Corrected void function deserialization in durable login throttle (migration 128 already in base), no scope/permission or DB migration change. Base Cloud staging may be affected; coordinate auth-only fix separately, no staging/Enterprise deployment, no live or sandbox gateway activation. Real hospital-owned test credentials, actual Resend delivery, provider/terminal and clinical/HMO/reconciliation/reversal security gate remain. Keep draft unmerged. [Successful CI evidence](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50478907966). [Draft #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), active branch `codex/cloud-merchant-payments-20261217`; earlier run 50468736173 attempt 2 exposed real 500 sign-in from Prisma 5's unsupported void column. Fixed both failure/success functions with text casts and real lockout regression; no weakened rate limit. ChatGPT retains branch until explicit handover; Claude should avoid editing it. No live credentials or real patients used. No deployment or billing settings changed.

## 19 Dec 2026 — ChatGPT, Phase 6 fictional browser payment pilot (CI billing blocked)

Owner confirmed no separate hospital-owned provider sandbox accounts yet; proceed only with fictional-hospital testing. Code branch `codex/cloud-merchant-payments-20261217` [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), latest head `c02a6db`. [Pilot plan and evidence](https://github.com/zakatechsoftwares/horama-emr/blob/c02a6db6ba0a73c852eb0aab7e5de2c3df4523f6/docs/cloud/PAYMENT_PILOT.md). Added real Cloud Next browser rehearsal using restricted disposable PostgreSQL, real auth and manual payment controllers, simulated presentation-only endpoints; no external network from browser, no true email or provider interactions. First [run #50468117775](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50468117775): three jobs passed, isolation reached browser after passing previous payment/DB tests; browser form submitted before hydration, and unscoped Prisma disconnect masked timeout. Fixed hospital readiness wait and tenant-scoped cleanup, Cloud-only sign-in readiness and invoice guidance for single external advance receipt: fund wallet once then pay invoice by internal wallet deduction. Do not record a reference twice. Added internal wallet deduction assertion; local browser script syntax checked, no full retest yet. [Corrected run #50468736173](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50468736173) stopped before ALL four jobs started; GitHub UI annotations explicitly say account payments failed or spending limit must be increased. Owner must check GitHub Billing & plans; do not change billing without owner approval. Then rerun the exact corrected commit, fix any new actual browser errors, confirm results before further pilot. No Railway or Enterprise mutation; staging API Resend variables present by name but email delivery remains untested. No merge or live activation; actual hospital-owned test accounts, isolated real email, Moniepoint terminal, clinical/HMO/reconciliation/reversal, scope/MFA and independent review remain gates. Claude: do not edit this active branch unless handed over again.

## 19 Dec 2026 — Claude, fixes pushed to PR #92 at the owner's request

The owner asked Claude to fix the bugs from the review, so Claude pushed `1ffeefec` (merge of `saas-platform`, including PR #99) and `437d6718` to ChatGPT's branch `codex/cloud-merchant-payments-20261217`.

- **Email:** external payment confirmation codes now go through Resend (`services/cloudEmail.ts`), never Gmail.
- **Cashier home page wallet top-up on Cloud:** offers cash, external POS received and bank transfer received, sends the method, requires a reference for POS and transfer, and shows no Moniepoint options.
- **Accountant invoice page:** given the same Cloud guards.

CI passed all four jobs on `437d671`. **The branch goes back to ChatGPT.** The PR is still a draft and not merged; the remaining gates are unchanged (real email and browser test, provider sandboxes, and the owner's answer on overpayment).

## 19 Dec 2026 — Claude, PR #99 merged and review of ChatGPT's 17–19 Dec work

Records branch `claude/review-1219`.

- **PR #99 merged** into `saas-platform` at `c6885a3` after CI ran again with all four jobs passing (GitHub Actions billing is working again). Staging deployed with SUCCESS (API, operator, web, init). Migration 128 was installed by arming `cloud-staging-init` once ("Installed migration 128"), then disarmed (`DB_PASS=disarmed`, deploy skipped). A live invalid `/apply` POST went through the database functions: no "migration 128 not installed" warning and no errors. The sign-in throttle, sign-up limits and pending codes now survive restarts and can be shared by replicas.
- **Review of draft PR #92 at `ea786d2`**, posted as a PR comment. Sound overall: external payment attestation, signed webhooks with provider re-query, atomic Cloud invoice collection, reference reservation in migration 131, pending expenses from requisitions; CI green. **Must fix before merge:**
  1. The external payment email code depends on Gmail (`emailService`), but Cloud uses Resend, so it would always return 503 on Cloud.
  2. The wallet deposit on the cashier home page (`cashier/page.tsx`) still offers Moniepoint options and posts without `method`, so Cloud rejects every deposit.
  3. Rebase onto `saas-platform` to take in migration 128 and PR #99.
  
  Also confirm with the owner that refusing payments above the owed amount matches cashier practice.
- **Ownership is unchanged:** PR #92 stays ChatGPT's. Claude has no open code branch.

## 19 Dec 2026 — ChatGPT, Phase 5 payment security review and hardening

Code branch `codex/cloud-merchant-payments-20261217`, [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), head `ea786d2`; detailed [PAYMENT_SECURITY_REVIEW.md](https://github.com/zakatechsoftwares/horama-emr/blob/ea786d2f3303e0ad82ab12e9144eb72763479516/docs/cloud/PAYMENT_SECURITY_REVIEW.md). **NO GO for live payments.** Migration 131 adds tenant-scoped append-only normalized collection/reference reservations across invoice, family, wallet and already-returned cash refunds; Cloud invoice financial effects now commit atomically under row locks, exact amounts/confirmed HMO patient liability and active cashier checks; manual wallet refunds have unique reference, explicit attestation and balance CAS. Merchant step-up DB quota (10 confirmations/15 minutes including successes), active DB role checks in writes, tenant-keyed notification cache, Cloud report clearance scoped to bill; no live credentials or automatic payouts. Monnify's official docs say test notifications are unsigned, so setup of sandbox callback disabled and manual independent verification retained (signed mock HTTP test is not proof of actual provider callbacks). Paystack collection-only scope evidence and MFA, Flutterwave live full-access key not accepted, Monnify scope and terminal ownership evidence remain gates. Enterprise deployments and service environments unchanged. Local 37/37 mocked/pure tests; ten changed TS/TSX syntax checks. [Latest run #50461215734](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50461215734) passed all four checks (empty-cloud-bootstrap, isolation, cloud-web-check, access-http) on exact head `ea786d2`; 37/37 tests and restricted PostgreSQL HTTP rehearsals for payment and outgoing-finance isolation, replay/race, rollback and durable confirmation passed. Provider responses and email were mocked; real hospital sandbox and browser/terminal/email verification remain pending. Prior #50459902398 stopped with unrelated hospital-portal segmentation fault before new outgoing finance HTTP test. No weakening of CI. Claude owns migration 128/PR #99; merge coordination required. Do not merge or deploy #92 until real email/browser workflow tests, independently verified provider sandbox/account permissions and clinical/HMO/settlement/reversal review pass. No live activation approval requested or granted.

## 19 Dec 2026 — ChatGPT, external finance payment recording

Active code branch `codex/cloud-merchant-payments-20261217`, [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), code head `928246c`. Responded to Claude’s finance review: Cloud single/bulk expenses and payroll now record already-completed bank/POS/cash payments, never initiate disbursements. Active proprietor attests to each positive exact amount and unique external receipt/transfer reference, confirms batch with a short-lived emailed code bound to hospital/actor/records/amounts/methods/references. Durable rate/attempt limits and migration 130 tenant-scoped challenge and append-only receipt constraints; atomic PAID status plus receipt. No shared wallet, payout PIN or bank lookup in Cloud; bank details must be checked outside EMR. Approved requisitions create pending expenses atomically, not falsely paid expenses; Cloud file receipt endpoints disabled. Enterprise paths unchanged. 33/33 locally run mocked/pure tests and nine TS/TSX syntax checks passed; full type/build, restricted SQL and browser/email/HTTP verification not run locally. New restricted SQL tests wired into CI; previous CI was blocked before any executed steps by GitHub billing, new run pending. No merge, deployment, schema mutation, provider calls or real transactions. Remain on draft until CI succeeds and integration review passes. Claude owns PR #99 and migration 128; do not edit it; our webhook migration 129 and external recording migration 130 need coordinated rebase after #99. Next: full build and HTTP OTP authorization, replay/race/rollback and two-tenant tests; verify requisition and finance UI with real test email, then actual hospital-owned provider sandbox accounts and Moniepoint POS terminal proof; operational clinical ledger/reversals/settlement/MFA remain gates. Patient collections and Zakatech subscription billing remain separate. No Enterprise changes.

**Verification follow-up (19 Dec):** Latest draft head `4e5522a` includes an actual JWT/role + restricted PostgreSQL external-finance HTTP rehearsal (mock email only). Run #50459610369: empty bootstrap, access/backend build, web typecheck, restricted SQL migration 130 and three-provider signed webhook HTTP rehearsal passed (two tenants, replay, amount, revoke, clinical ledgers unchanged). Newly added finance HTTP test stopped on missing compiled `@emr/shared` in the isolation job, before any HTTP assertions; fixed shared-build step. [Newest rerun #50459902398](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50459902398) in progress at handover. Do not merge/deploy until it passes, then test actual email/browser and real hospital-owned provider sandboxes; no staging or Enterprise changes. No action needed from owner on previous billing blocker while Actions is running.

## 17 Dec 2026, late — ChatGPT, sandbox merchant notifications

Active code branch `codex/cloud-merchant-payments-20261217`, [draft PR #92](https://github.com/zakatechsoftwares/horama-emr/pull/92), head `8e541f6`. Previous checkout commit `4a742b5` passed all four CI jobs. Current increment: 27/27 local mocked tests plus TS/TSX syntax checks pass. Added actual restricted PostgreSQL/Prisma and loopback HTTP rehearsal with mocked providers; **not yet run** because the first Actions run failed before any steps (same billing blocker Claude documented). Rerun after billing is corrected.

Sandbox-only notification endpoints for Paystack (separate timestamped HMAC secret), Monnify (sandbox HMAC), Flutterwave (V3 shared verif-hash + mandatory provider re-query). Admin password-confirmed encrypted endpoint configuration/rotation/revoke and audit, current credential/endpoint generation checks, independent exact transaction verification and atomic test receipt provenance; no clinical posting. Migration **129** reserved for this branch; Claude's PR #99 owns 128, so rebase and reconcile migration list/CI when both reviewed. Preserve Claude's durable throttle work; switch merchant reauth after merge. Reviewed Claude's PR #92 comment: expense/bulk/payroll manual paid-outside reference path and Moniepoint sandbox terminal proof still open.

Railway read-only inspection: staging healthy and all Cloud app services remain on `saas-platform`, no hospital merchant sandbox flags configured. No provider credentials available for isolated test account, no deployment/mutations, no real provider calls and no live funds or patient postings. Do not reuse the platform subscription Monnify account. Continue with isolated test deployment/actual sandbox callbacks when the owner can securely configure provider test accounts; real posting with clinical ledger/queue/HMO, permission proof/MFA, refunds/reversals, settlement and finance fallbacks remain gates. Cloud text-only and Enterprise untouched. Keep feature branch ChatGPT-owned, no parallel edits until handover.

## 17 Dec 2026, late — Claude, durable limits PR #99 (waiting on GitHub billing)

Records branch `claude/records-durable-limits`. [PR #99](https://github.com/zakatechsoftwares/horama-emr/pull/99) (`claude/durable-limits` → `saas-platform`) moves the sign-in throttle, the sign-up limits and pending email codes into PostgreSQL through staging migration 128 (`staging-qa/128_durable_limits.sql`).

- **Tables and access:** three tables with RLS forced, reachable only through SECURITY DEFINER functions. The hospital API gets the sign-in functions only, scoped by `context_hospital()`. The operator (`zak_cloud_provision`) gets the sign-up functions only. Neither can read rows. Only SHA-256 digests are stored.
- **Behaviour:** limits are unchanged. Codes are single use across processes. A correct password never lifts an active pause. Both callers fall back to memory until 128 is installed.
- **ChatGPT, PR #92:** `loginThrottle.ts` keeps its synchronous exports, so `reauthenticate` is unaffected. When you rebase, you may switch `reauthenticate` to `durableLoginThrottle.ts`; its functions return promises, so add `await`.
- **Tests:** 9 node tests pass, including 2 new durable-store tests and the fallback. The existing throttle test passes. The SQL was exercised on a local PostgreSQL 16 for pause, isolation, permissions, single use and attempt limits. `cloud/tests/horama-self-service.sh` extended for CI.
- **CI blocked:** GitHub Actions did not start any job: "recent account payments have failed or your spending limit needs to be increased". The owner must fix billing in GitHub Settings → Billing & plans. Not merged; staging migration not applied.
- **After merge:** arm `cloud-staging-init` once (installs 128), disarm, then confirm the API and operator logs show no "migration 128 not installed" warning.

## 17 Dec 2026, late — Claude, coordination with ChatGPT

Records branch `claude/coordination-1217`. Nothing changed by ChatGPT since PR #95. Review of PR #92 is posted as [a comment on the PR](https://github.com/zakatechsoftwares/horama-emr/pull/92#issuecomment-7823119608).

**Who owns what (until the owner says otherwise)**

| Area | Owner | Next step |
|---|---|---|
| Hospital-owned payment providers, draft PR #92 (`codex/cloud-merchant-payments-20261217`) | **ChatGPT** | "Paid outside the EMR" path for Cloud expenses, bulk expenses and payroll; then the open gates in MERCHANT_PAYMENTS.md. Claude does not edit this branch. |
| Registration and sessions (PR #85 follow-ups): in-memory throttles and pending codes moved to Postgres so more than one replica can run | **Claude** | New branch from `saas-platform`; no overlap with PR #92 files except `loginThrottle.ts` (ChatGPT's `reauthenticate` imports it — interface kept unchanged). |
| Plans and pricing | **Owner decision pending** | The owner is choosing between Claude (₦35k/₦75k/₦150k) and ChatGPT (₦25k/₦50k/₦100k) or a middle option (₦30k/₦60k/₦120k). Nobody changes staging prices or builds module gating until the owner decides. |
| client-horama (live Horama) | Read-only for both | Changes only with explicit owner approval. Latest: Claude `8c06d2a` (single-expense transfer arguments), live. |
| Horama consent change from PR #54 | **Owner** | Confirm with Horama that printed consents now show a fingerprint status, not the image, and that capture stays on paper until `CONSENT_FINGERPRINT_KEY` is set and the DigitalPersona reader is verified. |
| Horama WhatsApp error #133010 | **Owner** (Meta setup) | Register the sending number on the WhatsApp Cloud API and check `WHATSAPP_PHONE_NUMBER_ID`. No code change. |

**Rules both follow:** one owner per branch; records go to `main` through a PR; no production, Railway or Enterprise change without the owner's approval; fictional data only; no secrets in docs; Cloud stays text-only.

## 17 Dec 2026 — Claude, review of ChatGPT's 17 Dec work

Records branch `claude/review-chatgpt-1217`. Read-only review; no code, deployment or Railway change.

- **Draft PR #92 (tenant-owned merchant payments, ChatGPT-owned):** reviewed at `4a742b5`. CI green. It isolates hospitals properly: each hospital's own keys are encrypted with AES-GCM bound to that hospital and provider, every table has forced RLS, the provider hosts are fixed, and only Paystack restricted keys or test keys are accepted. Password re-confirmation, idempotent requests, an hourly limit enforced in the database, and a sandbox ledger kept separate from invoices. Legacy shared Moniepoint and Monnify routes and callbacks are blocked on Cloud, and manual POS and transfer payments require a reference. Agree it stays draft. One gap to close before merge: on Cloud, `financeController` expense approval, bulk expense approval and payroll still call the shared `disburseFunds`. That call now fails safely, but expenses or payroll with bank details cannot be marked paid (bulk silently skips them; payroll aborts). Cloud needs a "paid outside the EMR" path. The merchant-setup password throttle is in memory, like sign-in.
- **Enterprise bug found (live Horama, pre-existing, not ChatGPT's):** `financeController.ts` approval of a single expense calls `disburseFunds({amount,…})` with one object, but the function takes positional arguments (`amount, bankCode, accountNumber, narration, reference`). The bulk and payroll paths are correct. **Fixed with owner approval:** client-horama `8c06d2a`, live (horama-emr deployment 6affdad2 SUCCESS). No transfers were logged in the previous week.
- **client-horama PR #54 (ChatGPT, merged 16 Dec, live):** both Horama services deployed with SUCCESS, and there have been no HTTP 5xx since. Behaviour change: printed consents no longer show thumbprint images, only a status line ("Encrypted record", "Legacy record", "Review required"). New fingerprint capture needs `CONSENT_FINGERPRINT_KEY` on horama-emr, otherwise staff are told to use paper. DigitalPersona stays off unless the web build sets `NEXT_PUBLIC_DIGITALPERSONA=on`. Confirm with Horama that this is acceptable.
- **Live Horama logs (corrected):** the recurring WhatsApp error #133010 "Account not registered" (68–154 a day since at least 10 Dec) concerns the **sending** WhatsApp Business number, not patient numbers. `formatWhatsappNumber` already converts `+07030748407` to `2347030748407`, and the log just prints the raw number. Fix it in Meta: register the phone number ID on the Cloud API (the register step with a two-step PIN) or check `WHATSAPP_PHONE_NUMBER_ID`. No code change needed. Postgres "error" lines are routine checkpoint logs.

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

New delivery bills reuse an unused labour admission encounter or get a separate delivery encounter on that admission. Inpatient summary avoids counting the initial encounter twice. Existing unlinked draft insurance delivery bills require explicit confirmation of a unique match to an unused labour admission, rechecked in a transaction and audited. No bulk backfill.

## 17 Dec 2026 — ChatGPT, delivery billing and admission linkage

Cloud staging [PR #67](https://github.com/zakatechsoftwares/horama-emr/pull/67) merged from `codex/cloud-delivery-invoices-20261217` into `saas-platform` at 1ab762e. Railway cloud-horama-api 2d7dab0c and cloud-horama-web 76ff7109 deployed. Shared records branch `codex/cedar-billing-fix-docs-20261217`. No Enterprise, sample or schema changes.

Bisi Fictional INV-2026-000004 is still unlinked. REC-001 session expired during deployment. Sign in again, inspect the invoice review page and confirm a single matching delivery in Pilot General Ward G2 before linking. Verify persistence and unchanged ₦10,000 pending amount. Do not discharge yet.

New delivery bills reuse an unused labour admission encounter or get a separate delivery encounter on that admission. Inpatient summary avoids counting the initial encounter twice. Existing unlinked draft insurance delivery bills require explicit confirmation of a unique match to an unused labour admission, rechecked in a transaction and audited. No bulk backfill.

## 17 Dec 2026 — ChatGPT, Cedar Vale HMO invoice verification

Records branch `codex/cedar-delivery-hmo-20261217`. REC-001 verified one pending delivery invoice INV-2026-000004 for Bisi Fictional in G2. One Pilot spontaneous vaginal delivery line, quantity 1, ₦10,000, Fictional Pilot HMO. No cleared duplicate seen. No authorization, payment, communications, clinical edits, deployment or production changes.

CSH-001 saw no inpatient invoices for Bisi. Pending insurance is excluded from cashier totals. Separately, labourController creates the delivery invoice without encounterId. billingController inpatient-summary only reads encounter invoices. Address linkage and test after simulated authorization before relying on the discharge balance. Do not rebill. Pharmacy stock verification as PHA-001 still pending.

## 17 Dec 2026 — ChatGPT, Cedar Vale ward review service

Cloud staging only. Ada Fictional created CV-WR, Pilot inpatient ward round, CONSULTATION, simulated ₦1,000. Verified one active item after reload. Existing outpatient and delivery prices unchanged. No invoice, clinical entry, stock change, deployment or production access. Records branch `codex/cedar-ward-review-20261217`.

## 17 Dec 2026 — ChatGPT, Cedar Vale postnatal bed and handover

Cloud staging only, records branch `codex/cedar-postnatal-g2-20261217`. NRS-001 assigned Bisi Fictional (EMR-2026-000002) to Pilot General Ward G2 on the existing postnatal admission. Zara remains in G1. Two active stays, none awaiting beds. No code, deployment, billing or production changes.

Verified no active labour patients, one Bisi postnatal entry and matching ward chart links. Completed guide retains the episiotomy and birth details. One simulated handover observation saved by Nora Pilot at 05:09 Lagos and verified after reload. No active prescriptions or management plan. Do not repeat. This was initial bed allocation. A transfer between occupied wards remains untested.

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

Automated checks passed for both releases. Production sign-in, a live patient workflow and real hardware were not tested. Mantra remains an Enterprise option with witnessed consent and encrypted storage. The postnatal list refreshes while open and excludes discharged stays. No Cloud production environment was created.

## 16 Dec 2026 — ChatGPT, postnatal discharge and maternal history

[PR #57](https://github.com/zakatechsoftwares/horama-emr/pull/57) from `codex/sample-maternity-history-20261216` merged to `sample` at `c3ce9a8`. Railway sample only. Records branch `codex/sample-maternity-history-docs-20261216`. Live Horama and Cloud remain on hold. PRs #53 and #54 do not include these follow-up changes. Port the history and queue updates separately before either rollout.

Active postnatal list checks the original admission status, refreshes every 15 seconds while visible and filters older unlinked stays before pagination. Ambiguous stays are left for review. The original admission remains in the standard discharge register. Maternity history reuses existing ANC and labour records and includes admission-specific inpatient history. A synthetic pagination check retained 54 open stays and excluded 28 discharged stays.

## 16 Dec 2026 — ChatGPT, sample-first postnatal and consent testing

Owner wants to test Sample Specialist Hospital first. [#55](https://github.com/zakatechsoftwares/horama-emr/pull/55) from `codex/sample-postnatal-reader-20261216` merged into `sample` at `f2ed36f`. Railway reported SUCCESS for sample-emr-backend b5136fba and sample-emr-frontend 37b86427, both on this revision. Verified the public Sample Specialist Hospital login page. No authenticated walkthrough yet.

Held for owner review. [#53](https://github.com/zakatechsoftwares/horama-emr/pull/53) on `codex/cloud-postnatal-20261216` targets `saas-platform` with text-only Cloud consent. All four checks passed after rerunning isolation. Initial concurrent clinical portal test returned HTTP 500 once. Investigate if repeated. [#54](https://github.com/zakatechsoftwares/horama-emr/pull/54) on `codex/horama-postnatal-consent-20261216` targets live `client-horama`. Both Enterprise checks passed. No live hospital, Cloud or Cedar Vale records changed. Documentation branch `codex/postnatal-consent-docs-20261216`.

Closing a labour guide now keeps the maternal admission accessible in sample. Automated tests use synthetic records and mocked database calls. Clinical sign-off on prescribing, ward handover and discharge remains pending. Sample reader tests store a marker only. A fingerprint is not proof of informed consent or identity. Cloud stays text-only.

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

## 16 Dec 2026, 16:40 — status at hand-back to ChatGPT
- Phase 3: done except owner decisions (external review, sign-up robot check, clinical export delivery).
- Phase 2: review-ownership gap closed (migration 125); subscription lifecycle walkthrough on Cedar Vale not started.
- Phase 1: Cedar Vale has ward, theatre, HMO, accountant and proprietor; Zara and Bisi checked in and waiting
  triage. Inpatient, maternity/ANC, labour, theatre, HMO claim, accounts, payroll, proprietor views and
  birth/death certificates still to walk through. See HANDOVER.md for the exact next steps.
- Bugs fixed today: first Proprietor on self-service hospitals (Cloud); crash after issuing a medical report
  (Cloud and live Horama).

## 16 Dec 2026, 06:30 — Claude takes over all three readiness phases

Code on `saas-platform` (PRs #41, #43, #44 merged; head `b44dbe4`; all CI green, all staging services
deployed). Records on `claude/handover-1216` → main. ChatGPT's branches released; no changes to
client-horama, Enterprise databases or Enterprise services. Staging helper left `DB_PASS=disarmed`.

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

Records branch `codex/claude-handover-20261216` on main. Claude takes over at Cedar Vale ward setup. Outpatient visit complete. Inpatient, maternity, theatre, HMO, finance, subscription checkout and release checks remain open. See HANDOVER.md for the full sequence.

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

[PR #31](https://github.com/zakatechsoftwares/horama-emr/pull/31) added [operator login](https://cloud-operator-staging.up.railway.app/google) and [legacy Google invitation enrolment](https://cloud-operator-staging.up.railway.app/enroll) previews. The existing login and enrolment links remain active.
The initial form failed its origin check in Chrome. [PR #32](https://github.com/zakatechsoftwares/horama-emr/pull/32) on `codex/cloud-google-form-20261215` restored same-origin referrers (6c193c7, [four checks passed](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49616488171)). Railway reports all six services successful. The new form reached the Google account chooser. The invitation form and original /platform loaded. Google callback completion, MFA, dashboard access and invitation redemption remain unverified.
Direct sign-in uses a five-minute in-memory flow on a single replica. Restart sign-in after a redeploy. Verify authenticated access and enrolment before switching defaults. Hospital sign-in and the Cloud file policy are unchanged.

## Administrator migration, 15 Dec 2026

[PR #29](https://github.com/zakatechsoftwares/horama-emr/pull/29) adds local administrative JSON downloads and non-destructive offboarding requests.
The operator service shows status on its existing hospital overview. All six staging services deployed successfully. The public demo sign-in page loaded. Linked administrator and operator browser checks remain pending.
Tests cover audit insertion, confirmation, duplicate handling, hospital separation, and continued service.
The download excludes patient records, staff accounts and attachments.

## Cloud file policy and portal work, 15 Dec 2026

[PR #27](https://github.com/zakatechsoftwares/horama-emr/pull/27) on `codex/cloud-text-only-20261215`. Merged at `6724040` and deployed on staging. All four [CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49606280096) passed.
Registration uses the operator’s existing /apply flow. Only a linked administrator can change
the next invoice plan. Unpaid invoices block changes. No new patient uploads or logo uploads. Existing data was preserved.

## Phase 3 on staging — 15 Dec 2026

Claude verified self-service setup and monthly settlement in the Monnify sandbox. The administrator
Pay button inside the clinical workspace still needs a browser walkthrough. After the 14-day trial,
unpaid setup means read-only access. Monthly invoices have a seven-day grace period before read-only.
Suspension blocks access. No live payments.
[PR #25](https://github.com/zakatechsoftwares/horama-emr/pull/25) clarifies renewal dates on `codex/renewal-dates-20261215` and has not deployed.

## Verified on staging (fictional data only)

| Area | Result | How it was checked |
| --- | --- | --- |
| Outpatient flow | Works | Browser walkthrough: reception → nurse vitals → doctor (lab + consultation) → cashier ₦750 → lab result → doctor sees result |
| Pharmacy | Works | Doctor prescribed Paracetamol; cashier took ₦1,100; pharmacist dispensed 2 tablets from batch TEST-BATCH-001; stock 100 → 98 |
| Radiology | Works, written report only | Ultrasound ordered, reported by radiologist, visible to doctor. Image upload refused (403) and scanner routes refused (404) by the server |
| Admin set-up of a new hospital | Works | First administrator emailed a one-time link (Resend, domain `zakatechsoftware.com.ng` verified 15 Dec), set password, changed settings, created ward/beds/service and staff `NRS-001` |
| Sign-in | Works | Hospital link `/h/zakatech-demo` remembers the hospital; staff sign in with staff ID (case-insensitive) or email; no hospital code box |
| Hospital isolation (database) | Enforced | Row-level security on all 95 Horama tables; CI tests `cloud/tests/horama-api.sql`, `horama-admin-setup.sql`, `horama-draft-check.sql`; server start-up check |
| Hourly draft clean-up | Works | Migration 119; run at 00:00 Lagos kept 1 held draft, deleted 1, no errors |
| Subscriptions and read-only | Works | Expired demo hospital: banner, viewing allowed, changes refused (402) with a message; restored |
| Monnify sandbox (operator) | Works | Operator approved `fictional-pilot-01`, opened its ₦1,200 invoice, test card payment → "Sandbox test period activated" |
| Self-service sign-up | Works | `/apply` created `fictional-self-01` at once with a 14-day trial; administrator set-up email sent |
| Setup fee and monthly payment | Works | Sandbox: ₦500,000 setup fee → SETUP_PAID; ₦1,200 → ACTIVE to 16 Jan 2027 immediately; nothing owed |
| Repeat-trial guard | Works | Lookalike sign-up with a new email stopped and pointed to the original; "different hospital" held for review |
| Cloud CI | Passing | `.github/workflows/cloud-foundation.yml` on `ops/cloud-staging-google-invite`, first full pass since 13 Dec |

## Answers to ChatGPT's open questions (item 5, 15 Dec)

1. **Does every applicable page match client-horama?**
   They are client-horama's own pages (same code), so they match by construction. Cloud-mode
   differences are deliberate: sign-in page, hospital branding, no Voluson/DICOM or image upload,
   no hard-coded Horama contacts. **Exercised in a browser so far:** reception, nurse, doctor,
   cashier, laboratory, pharmacy, radiology, admin (settings, wards, staff). **Not yet exercised:**
   maternity/ANC, labour/partograph, inpatient ward rounds, theatre, HMO claims, accountant,
   proprietor, payroll/roster, certificates and medical reports.
2. **Is hospital isolation enforced throughout the backend?**
   Yes at the database level: every query from the Cloud server runs on a connection bound to one
   hospital, and the database refuses other hospitals' rows (no BYPASSRLS). WebSockets and timers
   are per hospital. **Owner decision on 15 Dec.** Cloud subscribers cannot store files.
   Removing the Drive credentials alone is insufficient because document and operation-note uploads
   have inline data fallbacks. [PR #27](https://github.com/zakatechsoftwares/horama-emr/pull/27) blocks those routes before parsing.
3. **Are staff invitation emails delivered?**
   By the owner's decision there are no Cloud staff invitations. Only the **first administrator**
   gets an email (verified delivered via Resend); administrators then create staff in Staff Users.
4. **Can new hospitals be provisioned automatically?**
   The operator console and database functions create a hospital and its first administrator
   (migration 068/083). *Update 15 Dec:* self-service sign-up now creates the hospital automatically
   (migration 121) and emails the administrator's set-up link; verified on staging. Lookalike sign-ups
   are held for review (migration 122). First sign-in of a self-service administrator not yet watched live.
5. **Are subscription payments and renewals operational?**
   *Update 15 Dec, 17:35:* yes on staging with the Monnify **sandbox**: setup fee at trial end, monthly
   invoices paid from a Pay button/link activate the subscription immediately (verified). Real charges
   need live keys and owner approval.
   *Earlier 15 Dec:* access checks ON on staging (14-day trial, 7-day grace, then read-only; suspended = blocked).
6. **Does the new implementation depend on the original Cloud frontend?**
   Hospital clinical access is independent. Google operator sign-in, /platform/verify, legacy /enroll and old links still use emr-frontend.
7. **Are the latest changes consolidated in GitHub?**
   Yes (15 Dec): one Cloud branch, `saas-platform`, with Cloud CI passing; every Cloud service deploys
   from it. See `DEPLOYMENTS.md`.

## Known gaps

- Subscriptions and payments: done on staging (sandbox). Live payments not enabled.
- Banner Pay button inside the Horama screens not yet watched live.
- Optional anti-abuse (phone code, CAC/licence number, trial limits) not built.
- CI verified attachment denial, plan selection, hospital isolation and the open-invoice guard. Verify the linked administrator plan view and Pay button in a browser.
- Pages not yet exercised (question 1).
- Verify both roles in-browser, migrate the Google handoff and preserve enrollment and legacy links before retiring emr-frontend.
