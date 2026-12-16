# Zakatech EMR Cloud — Project status

Updated 16 Dec 2026 by ChatGPT at handover to Claude. Staging only; no Cloud production yet.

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
