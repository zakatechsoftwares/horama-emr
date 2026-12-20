# Zakatech EMR — Architecture

Shared record for everyone working on this repository (the owner, Claude, ChatGPT).
Update it when the architecture changes; say what changed in `HANDOVER.md`.

Last reviewed: 15 Dec 2026, by Claude.

## Two products, one code base

| | Zakatech EMR **Enterprise** | Zakatech EMR **Cloud** |
| --- | --- | --- |
| Who | One hospital (e.g. Horama Specialist Hospital) | Many hospitals on a subscription |
| Deployment | Its own Railway project, server, web and database | Shared servers and one shared database |
| Hospital isolation | Separate database | Row-level security in the shared database (every row carries `hospital_id`) |
| Screens | client-horama's screens | The **same** client-horama screens, built in Cloud mode |
| File attachments | Available | Excluded by owner decision on 15 Dec. Clinical text, database records and printing remain available. |
| Machine integration (GE Voluson / DICOM) | Yes | **No** — radiology is a written report only, no image upload |
| Sign-in | Email + password | Hospital's own link (`/h/<code>`), then staff ID or email + password |
| Status | In production (Horama) | Staging only |

Rule: Enterprise hospitals must never be disrupted by Cloud work. Cloud behaviour is switched
on only by Cloud settings (below); with them off, the code behaves exactly as Enterprise.

## Cloud: how client-horama's code runs for many hospitals

- **Cloud switches.** Server: `CLOUD_TENANT_MODE=on` (set in `Dockerfile.cloud-api`).
  Web: `NEXT_PUBLIC_CLOUD_MODE=on` (set in `Dockerfile.cloud-web`). Both images are built from
  branch `ops/cloud-horama-tenant` (client-horama plus the Cloud changes).
- **Which hospital a request is for.** `packages/emr-backend/src/lib/tenant.ts`: from the JWT
  (`hid` claim) when signed in; otherwise from the hospital code in the request (sign-in,
  set-up link). Unknown codes get 404.
- **Database isolation.** `lib/prisma.ts` opens one small connection pool per hospital, each
  with `zakatech.hospital_id=<uuid>` set on the connection. The login role `zak_horama_api`
  can only see and change rows whose `hospital_id` equals that value (policies in
  `cloud/sql/117_horama_api.sql`, on all 95 Horama tables, FORCE RLS, no BYPASSRLS).
  The server refuses to start if the isolation check fails.
- **Realtime and timers.** WebSocket messages only go to sockets of the same hospital.
  Hourly/daily jobs run once per hospital. Gmail listener, DICOM listener and WhatsApp
  reminders are off on Cloud.
- **Branding.** [PR #27](https://github.com/zakatechsoftwares/horama-emr/pull/27) uses the main hospital settings for the display name, address, contact
  details and tagline with the Cloud profile as fallback. Use the standard Cloud icon. Logo uploads
  are excluded along with patient documents, requisition receipts and operation-note images.
- **First administrator.** A new hospital's first ADMIN has no password. They request an
  emailed one-time link (`/setup-admin`, migration 118, Resend), choose a password, then
  create all other staff in Horama's **Staff Users**. There are no Cloud staff invitations.

## Administrative records and offboarding

The native API uses the staff identity from the signed request and the current hospital context.
Migration 124 checks the active administrator against the hospital membership and staff link.
The V1 download is generated on demand and audited. It does not store a client attachment.
An offboarding request creates a review record only. Acknowledgement leaves clinical export,
retention, continued access and termination decisions separate. The operator overview stays on
the operator origin and uses the existing Google handoff and authenticator.

## Cloud: services

| Service | Role |
| --- | --- |
| `cloud-horama-web` | client-horama's screens, Cloud build |
| `cloud-horama-api` | client-horama's server, Cloud mode |
| `Postgres-N8Lf` (database `zakatech_cloud_staging`) | Shared Cloud database (`cloud_core`, `cloud_emr` schemas) |
| `cloud-operator` | Zakatech's operator console: hospital applications, provisioning, subscription sandbox (Monnify) |
| `emr-frontend` (zakatech-hms…) | The earlier Cloud site. Clinical screens retired (they redirect to `cloud-horama-web`). Still hosts: hospital admin portal (legacy profile and plan), platform overview, onboarding |
| `cloud-staging-init` | One-off set-up job (installs migrations 117–119, fictional staff). Idle unless its `DB_PASS` is armed |

Details, branches and IDs: `DEPLOYMENTS.md`.

## Database changes

Cloud database changes are numbered SQL files in `cloud/sql/` with tests in `cloud/tests/`,
listed in `cloud/staging-migrations.json` and run by CI (`.github/workflows/cloud-foundation.yml`)
on branch `ops/cloud-staging-google-invite`. Enterprise databases use Prisma migrations
(`packages/emr-backend/prisma`) and are not touched by Cloud work.
