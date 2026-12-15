# Zakatech EMR Cloud — Project status

Last updated: 15 Dec 2026 (17:35 Lagos), by Claude. Staging only; no Cloud production yet.

## Phase 3 in review — 15 Dec 2026, ChatGPT

[PR #11](https://github.com/zakatechsoftwares/horama-emr/pull/11) adds opt-in subscription checks and sandbox reconciliation on `codex/cloud-subscription-access-20261215`.
[CI on bd7269f](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49534381474) passed all three jobs, including fresh PostgreSQL setup, isolation tests, backend build, Cloud and Enterprise access tests, and simulated payment checks. No Railway walkthrough yet.
Staging still runs the previous behaviour. Hospital onboarding through paid renewal, expiry and session recovery need an integrated walkthrough.
There is no automatic commercial charge or live settlement. Reminders appear at sign-in. No emergency read-only workflow has been activated.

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
   are per hospital. **Gap (not a leak):** file uploads (patient documents, requisition receipts,
   operation-note files) use Google Drive, which is not configured on Cloud, so they currently
   fail. Cloud needs per-hospital file storage before those features are used.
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
   *Earlier:* not on the Horama screens. Plans and the Monnify sandbox live in `cloud-operator` and the old
   portal, but `cloud-horama-api` does not yet check a hospital's subscription, so an expired
   hospital could still sign in. **Open — highest-priority product gap.**
6. **Does the new implementation depend on the original Cloud frontend?**
   Not for clinical work or sign-in. It still relies on `emr-frontend` for: editing the hospital
   profile/logo (which the Horama screens display), choosing a plan, Zakatech's platform overview,
   and onboarding pages.
7. **Are the latest changes consolidated in GitHub?**
   Yes (15 Dec): one Cloud branch, `saas-platform`, with Cloud CI passing; every Cloud service deploys
   from it. See `DEPLOYMENTS.md`.

## Known gaps

- Subscriptions and payments: done on staging (sandbox). Live payments not enabled.
- Banner Pay button inside the Horama screens not yet watched live.
- Optional anti-abuse (phone code, CAC/licence number, trial limits) not built.
- File storage for uploads on Cloud (question 2).
- Pages not yet exercised (question 1).
- `emr-frontend` still needed for profile/plan/onboarding (question 6).
