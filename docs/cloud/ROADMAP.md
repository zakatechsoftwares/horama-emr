# Roadmap — Zakatech EMR Cloud

Agreed order (owner, Claude, ChatGPT — 15 Dec 2026). Tick items in `PROJECT_STATUS.md` as they finish.

1. **Tidy staging** — remove the unused `emr-backend` and its `Postgres` (owner approval needed for
   deleting a database). Consider turning `cloud-staging-init` into a one-off task.
2. **One Cloud branch** — merge `ops/cloud-horama-tenant`, `ops/cloud-staging-google-invite` and
   `ops/cloud-staging-horama-api-init` into `saas-platform`; point every Cloud service at it;
   keep Cloud behaviour behind the Cloud switches so Enterprise is unaffected.
3. **Subscriptions on the Horama screens** — `cloud-horama-api` checks the hospital's plan;
   expired or suspended hospitals see a renewal message instead of signing in; Monnify payment and
   webhook reconciliation; renewal reminders.
4. **Per-hospital file storage** — so patient documents, receipts and operation-note files work
   on Cloud without mixing hospitals.
5. **Move the remaining portal pages** (hospital profile/logo, plan, onboarding) into the Horama
   screens, then retire `emr-frontend`.
6. **Pilot with a second fictional hospital** — operator creates it → first-admin email → staff →
   one patient end to end → payment → renewal/expiry. Exercise the pages not yet tested
   (maternity/ANC, labour, ward, theatre, HMO, accountant, proprietor, payroll, certificates).
7. **Security and recovery** — independent security review, load test, backup restore,
   per-hospital export.
8. **Production** — separate Cloud production environment, own domain (e.g. `app.<domain>/h/<code>`),
   monitoring, then one real pilot hospital before wider release.

Enterprise hospitals (Horama) continue unchanged throughout.
