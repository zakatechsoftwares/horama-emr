# Deployments — Railway services, branches and responsibilities

Last updated: 15 Dec 2026, by Claude. Values of secrets are never recorded here.

## Railway project `zakatech-emr-staging` (Cloud staging)

Project `352c0475-0844-49d9-8e2f-a7130cfa86c5`, environment `staging` `8191156f-0889-4eac-b9ef-3872603d7832`.

| Service | ID | Source | Address | Responsibility | Status |
| --- | --- | --- | --- | --- | --- |
| cloud-horama-web | `fe7d86b5…` | `ops/cloud-horama-tenant`, `Dockerfile.cloud-web` (auto-deploy) | cloud-horama-web-staging.up.railway.app | client-horama screens, Cloud build | Keep |
| cloud-horama-api | `d1815de7…` | `ops/cloud-horama-tenant`, `Dockerfile.cloud-api` (auto-deploy) | cloud-horama-api-staging.up.railway.app | client-horama server, Cloud mode | Keep |
| Postgres-N8Lf | `ea548e25…` | Railway Postgres 18 | private | Cloud database `zakatech_cloud_staging` | Keep |
| cloud-operator | `fa80935d…` | `ops/cloud-staging-google-invite` @ `b6a4d57` (pinned) | cloud-operator-staging.up.railway.app | Operator console, provisioning, Monnify sandbox | Keep |
| emr-frontend | `fc7566b4…` | `ops/cloud-staging-google-invite` @ `2bb7e13` (pinned), `Dockerfile.cloud` | zakatech-hms.up.railway.app | Hospital admin portal (profile, logo, plan), platform overview, onboarding. Clinical paths redirect (307) to cloud-horama-web | Keep until those pages move |
| cloud-staging-init | `ca5f64e6…` | `ops/cloud-staging-horama-api-init` | none | One-off set-up job; runs only when `DB_PASS` is armed, then set back to `disarmed` | Keep (could become a one-off task) |
| emr-backend | `0ebe8cfe…` | `integration/super-main` @ `1cae625` | none | Older Enterprise server copy; no requests in 48 h | Proposed for removal |
| Postgres | `983e5eb4…` | Railway Postgres 18 | private | Database used only by emr-backend | Proposed for removal |

Key Cloud server settings (names only): `CLOUD_TENANT_MODE`, `DATABASE_URL` (login role
`zak_staging_horama`), `JWT_SECRET`, `JWT_REFRESH_SECRET`, `CORS_ORIGIN`, `CLOUD_WEB_URL`,
`RESEND_API_KEY`, `CLOUD_INVITE_FROM` (`Zakatech EMR <noreply@zakatechsoftware.com.ng>`),
`CLOUD_SETUP_LINK_LOG` (`off`). Web: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`.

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

| Branch | Head (15 Dec) | Purpose |
| --- | --- | --- |
| `client-horama` | `c979052` | Horama Enterprise production code. Last two commits (`d7aff4b` radiology indications, `c979052` paid amount) approved by the owner |
| `ops/cloud-horama-tenant` | `c8f05fb` | client-horama + Cloud tenant mode (server and web) |
| `ops/cloud-staging-google-invite` | `2bb7e13` | Cloud SQL migrations/tests (`cloud/`), CI, operator, old Cloud site |
| `ops/cloud-staging-horama-api-init` | `86cc032` | Staging init job (`staging-qa/`) |
| `ops/cloud-staging-horama-ward-116` | `4e46956` | Earlier ChatGPT work; contained in `ops/cloud-staging-google-invite` |
| `saas-platform` | `a492418` | Intended long-term Cloud branch (not yet updated with the above) |
| `integration/super-main` | `3fa0fe2` | Enterprise integration branch (feeds emr-backend) |
| `main` | `0e2c871` | Default branch; holds these coordination documents |
| `sample` | — | Enterprise demo |
