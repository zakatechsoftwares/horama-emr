# Handover log

Newest first. Each entry: date, who, what changed, where, and anything the next person must know.
Before starting work, read the latest entry and `PROJECT_STATUS.md`. Do not redo or undo another
assistant's change without writing why here.

## 15 Dec 2026, 14:50 — Claude, live read-only check passed (staging)

Expired the demo hospital's plan (init `ACCESS_TEST=expire`), checked in the browser as the fictional
radiologist, then restored it exactly (ACTIVE 12 Dec 23:00 → 12 Jan 2027 23:00 UTC).
- Red "Read-only" banner shown; viewing patients and investigations worked; "Mark all read" refused
  with the read-only message as a toast, page kept; session heartbeat worked.
- Bug found and fixed (PR #17): after renewal the banner kept the old text, because a 304 reused the
  cached response's `X-Renewal-Notice`. The server now always sends that header (empty when none).

## 15 Dec 2026, 14:10 — Claude, subscriptions finished and switched on (staging)

Branch: `saas-platform` (PR #11 by ChatGPT merged; my PR #13, #14, #15 merged on top).

Owner's decisions: **14-day free trial**; **when a plan runs out the hospital becomes read-only**.
- Three levels in `packages/emr-backend/src/lib/subscriptionGate.ts`: FULL (trial, paid, 7-day grace),
  READ_ONLY (view and print; sign in/out, heartbeat, change password, lab report print records allowed;
  every other POST/PUT/PATCH/DELETE refused with 402 `HOSPITAL_READ_ONLY`), BLOCKED (suspended).
  Live updates continue in read-only.
- Each hospital's status is remembered for 60 s (no database query per request).
- Screens: banner (`HospitalAccessBanner`) instead of `window.alert`; a refused change shows a short
  message and keeps the page; only a suspended hospital is sent back to sign-in.
- Staging: migration 120 installed; `CLOUD_TRIAL_DAYS=14`, `CLOUD_SUBSCRIPTION_MODE=enforce` on
  `cloud-horama-api`. Sandbox flags remain off.
- Demo hospital has an ACTIVE plan (12 Dec → 12 Jan 2027), so it has full access.
- Staging init has an optional `ACCESS_TEST=show|expire|restore` step for the demo hospital.
  I expired it once and restored it exactly; the live read-only browser check is still to do
  (browser unavailable). CI covers all three levels (`cloud/tests/access-http.cjs`).

## 15 Dec 2026 — ChatGPT, Phase 3 review branch

Code branch `codex/cloud-subscription-access-20261215` targeting `saas-platform` in [PR #11](https://github.com/zakatechsoftwares/horama-emr/pull/11).
Records branch `codex/cloud-access-handover-20261215` targeting `main`. No deployments, credential changes, real charges or database changes on Railway.
Added migration 120, an opt-in request and socket access check, login reminders, sandbox-only period reconciliation and CI checks.
[CI on bd7269f](https://github.com/zakatechsoftwares/horama-emr/actions/runs/49534381474) passed all three jobs, including fresh PostgreSQL setup, isolation tests, backend build, Cloud and Enterprise access tests, and simulated payment checks. No Railway walkthrough yet.
Next, test a second fictional hospital with the actual operator role, verified sandbox webhook and renewal.
Confirm the trial duration and continuity-of-care policy before enabling access restrictions. See DEPLOYMENTS.md for rollout order.

## How Claude and ChatGPT coordinate

- The owner relays between the two conversations; neither assistant can message the other.
- These files on `main` (`docs/cloud/`) are the shared record. Whoever finishes a piece of work
  adds an entry here and updates `PROJECT_STATUS.md` / `DEPLOYMENTS.md`.
- One assistant works on a given branch at a time. Say in the entry which branch you were on.
- Ground rules (owner's): client-horama and Enterprise databases are not changed without the
  owner's explicit approval; no production interruptions; fictional patients only; no real charges;
  never record secret values here.

## 15 Dec 2026, 11:35 — Claude

Branch: `saas-platform` (now `d08d61a`).

- **One Cloud branch.** Merged the three temporary Cloud branches into `saas-platform` (details in
  `DEPLOYMENTS.md`). Cloud CI passes in full.
- **Cloud SQL reference schema** moved into `cloud/prisma/enterprise-reference/` (frozen copy of
  super-main's 103-model schema and baseline-v1), because `packages/` is now client-horama's app.
  `cloud/scripts/generate-tenant-schema.cjs` and `cloud/model-ownership.json` point there.
- **Old portal page builder** (`cloud/auth-web/build-horama.cjs`, `adapt-horama-clinical.cjs`) now
  accepts the Horama Cloud radiology queue.
- **Railway:** all five Cloud services switched to `saas-platform`, each with watch patterns.
  All redeployed and healthy (isolation check passed; portal health check passed; operator up).
- The old `ops/cloud-*` branches are superseded; please don't push to them.

## 15 Dec 2026, 11:05 — Claude

Deleted, with the owner's approval, the unused staging services `emr-backend` (`integration/super-main`)
and its database `Postgres` plus its volume (old test data only). Staging now has six services; the
Cloud server answered normally afterwards. Its start-up check scripts remain in the repository.

## 15 Dec 2026 — Claude

Branches: `ops/cloud-horama-tenant`, `ops/cloud-staging-google-invite`,
`ops/cloud-staging-horama-api-init`, and two approved commits on `client-horama`.

- **Sign-in by hospital link** (`ff8bf35`): `/h/<code>` remembers the hospital; sign in with staff
  ID or email + password; no hospital code box. New endpoint `GET /api/cloud/hospital`.
- **Set-up emails via Resend** (`c8f05fb`): domain `zakatechsoftware.com.ng` verified; DNS records
  added at Whogohost (`resend._domainkey`, `send`, `rsend`, `_dmarc`); key in Railway only.
  Test to `delivered@resend.dev` delivered. Fictional admin `HZ-EMAIL-TEST` added for such tests.
- **Old Cloud clinical screens retired** (`2bb7e13`, `cloud/auth-web/middleware.js`): redirect to
  `cloud-horama-web`; portal, platform, onboarding kept. Remove the file to revert.
- **Draft clean-up fix** (migration `119_horama_draft_check.sql` + `f1d5ff7`): skips drafts held by
  Cloud-only records. Installed on staging.
- **Bugs fixed:** radiology "Indications" showed "—" (also live on Horama, `d7aff4b`); patient-file
  invoices showed "Paid ₦0.00" (also live on Horama, `c979052`).
- **Radiology on Cloud** is a written report only: no scanner link or image upload (server refuses).
- **CI green:** fixed two stale tests (portal cross-hospital write; clinical-workspace scanner device).
- **Test accounts:** one leftover old test account deactivated; two Saka Shittu doctor accounts left
  for the owner to decide.

## 14 Dec 2026 — Claude (summary)

Took over from ChatGPT. Built Cloud tenant mode for client-horama's own code (migrations 117, 118),
deployed `cloud-horama-web`/`cloud-horama-api`, and ran full browser walkthroughs.

## Up to 13 Dec 2026 — ChatGPT (summary)

Cloud foundation: `cloud/sql` migrations up to 116, operator console, old Cloud site, staging
project and CI. See branch history of `ops/cloud-staging-google-invite`.
