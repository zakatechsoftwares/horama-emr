# Roadmap — Zakatech EMR Cloud

Agreed order (owner, Claude, ChatGPT — 15 Dec 2026). Tick items in `PROJECT_STATUS.md` as they finish.

1. **Tidy staging** — ✅ `emr-backend` and its `Postgres` (with its volume) deleted 15 Dec, owner-approved.
   Still to consider: turning `cloud-staging-init` into a one-off task.
2. **One Cloud branch** — ✅ done 15 Dec: `saas-platform`, CI green, all Cloud services deploy from it.
3. **Subscriptions on the Horama screens** — ✅ on staging 15 Dec (sandbox): 14-day trial, read-only
   when unpaid, self-service sign-up, setup fee, Pay button, immediate activation, repeat-trial guard.
   Still to do: live Monnify keys (owner approval); optional phone code, CAC/licence number and trial limits.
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
