# Deployments — Railway services, branches and responsibilities

Last updated: 15 Dec 2026 (17:35 Lagos), by Claude. Values of secrets are never recorded here.

## Phase 3 — 15 Dec 2026 (ChatGPT's plan; now applied on staging by Claude, see HANDOVER)

PR #11 on `codex/cloud-subscription-access-20261215` is separate from Railway's deployment branch. No Railway configuration changed.
For a fictional staging pilot only, after review:

1. Back up staging. Apply `cloud/sql/120_horama_access.sql` once as the migration administrator. The existing init image only copies 117–119.
2. Check hospital context, dates and subscription state before enforcing. Confirm the operator login is a member of zak_cloud_provision. Verify the signed sandbox webhook and independent provider query using a fictional invoice.
3. The operator flag CLOUD_SANDBOX_RECONCILIATION=on selects the new worker functions. The API flag CLOUD_SANDBOX_ACCESS=on accepts current verified test periods in staging or disposable CI only. Never set either in production.
4. CLOUD_TRIAL_DAYS is optional (1–365 from hospital creation, default disabled). Existing subscription records use the database lifecycle and 168-hour grace rule. Verify that every test hospital has intended access first.
5. CLOUD_SUBSCRIPTION_MODE=enforce on the Cloud API gates clinical requests and sockets. The portal remains available for renewal. Recheck suspended, expired, renewed and active sessions. Disable the flag and restart the API to roll back enforcement. Keep enforcement off pending a continuity-of-care decision.

## Railway project `zakatech-emr-staging` (Cloud staging)

Project `352c0475-0844-49d9-8e2f-a7130cfa86c5`, environment `staging` `8191156f-0889-4eac-b9ef-3872603d7832`.

| Service | ID | Source | Address | Responsibility | Status |
| --- | --- | --- | --- | --- | --- |
| cloud-horama-web | `fe7d86b5…` | `saas-platform`, `Dockerfile.cloud-web`; watches `packages/emr-web`, `packages/shared` | cloud-horama-web-staging.up.railway.app | client-horama screens, Cloud build | Keep |
| cloud-horama-api | `d1815de7…` | `saas-platform`, `Dockerfile.cloud-api`; watches `packages/emr-backend`, `packages/shared` | cloud-horama-api-staging.up.railway.app | client-horama server, Cloud mode | Keep |
| Postgres-N8Lf | `ea548e25…` | Railway Postgres 18 | private | Cloud database `zakatech_cloud_staging` | Keep |
| cloud-operator | `fa80935d…` | `saas-platform`, `Dockerfile.operator`; watches `cloud/server`, `cloud/prisma`, `cloud/platform-dashboard` | cloud-operator-staging.up.railway.app | Operator console, provisioning, Monnify sandbox | Keep |
| emr-frontend | `fc7566b4…` | `saas-platform`, `Dockerfile.cloud`; watches `cloud/auth-web`, `cloud/server`, `cloud/prisma`, `packages/emr-web` | zakatech-hms.up.railway.app | Hospital admin portal (profile, logo, plan), platform overview, onboarding. Clinical paths redirect (307) to cloud-horama-web | Keep until those pages move |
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
