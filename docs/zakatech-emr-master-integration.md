# Zakatech EMR master integration — phase 1

Owner: Zakatech Software. Product: Zakatech EMR — Complete Hospital Management System.

## Target
- main: hospital-independent superset of reusable modules.
- saas-platform (future): Zakatech EMR Cloud; shared PostgreSQL database with strict tenant isolation and hospital-level subscriptions.
- client-* branches: Zakatech EMR Enterprise; dedicated application deployments and dedicated databases.
- sample: fictional-data demonstration.

## Production safety
This integration branch is not a deployment source. Do not merge it into main, deploy it, or run migrations against existing databases until reviewed. Leave sample, client-horama, client-al-ameen and client-al-barka unchanged. Verify all hosting providers and CI deployment triggers before any production-bound merge. Use an isolated disposable PostgreSQL database with synthetic records; validate a fresh migration and a restored synthetic/authorized sanitized legacy schema. Preserve existing migration histories and avoid resetting databases. Rollback plans and verified backups are required before release.

## First candidate
Selectively add the eight orthopaedic/physiotherapy/implant models, enum and reverse relations from client-al-barka while preserving all main schema fields. Retain the source migration identity to avoid duplicating it in existing customized migration histories. Review dependencies and schema drift before applying it anywhere. This is a schema-only candidate: shared role types, route registration, controllers, services, UI, permissions and tests are not yet integrated. Do not release.

## Release gates
1. Complete branch-by-branch module inventory and compare actual file contents, not only Git history.
2. Port specialist controllers, role maps, UI, routes and shared types; review authorization and clinical data integrity.
3. Build backend and frontend; run Prisma validation, generate, migration tests, clinical workflow regressions and authorization tests.
4. Review all differences and merge only verified reusable changes to main after checking deployment triggers.
5. Add common tenant-aware identity, scoped unique constraints and foreign keys, scoped queries, RLS with non-bypass application credentials, storage/cache/job/socket isolation. Test denial across tenants.
6. Create saas-platform only from a verified master; separate staging database and credentials. Add onboarding, plan entitlements, billing, idempotent verified webhooks and safe clinical access during arrears.
7. Keep Enterprise deployments and databases independent; migrate each only through a separately approved release.

## Phase 2A — staged specialist backend
Four controllers and the implant stock alert service are ported from client-al-barka. Shared UserRole includes PHYSIOTHERAPIST; sidebar role mapping is a placeholder until the UI is integrated. The routes and alert cron are disabled by default and blocked when DEPLOYMENT_MODE=MULTI_TENANT. For isolated single-tenant integration testing only, set ENABLE_SPECIALIST_MODULES=true and DEPLOYMENT_MODE=SINGLE_TENANT after applying migrations to a disposable database. No production settings should be changed. The flag is not a security boundary or a replacement for tenant-aware authorization. Before release: review all read/write permissions, role mappings, clinical record integrity, stock concurrency, socket delivery, migration compatibility, and run full backend/frontend builds and tests. No tests have been executed by this commit.

## Phase 3–4 — frontend wiring and audit checkpoint
Specialist pages, components and workflow connections have been staged. See [branch audit](zakatech-emr-branch-audit.md) for verified direct comparisons, remaining audit limits and release gates. Backend activation now requires explicit single-tenant mode. No production release is authorized by this checkpoint.

## Staging build safety
The separate Railway staging project uses a dedicated new PostgreSQL database, no production credentials and STAGING_MODE=true. This disables appointment reminder, Gmail and DICOM listeners, and blocks outbound WhatsApp sends and uploads at the service level. Do not configure live payment, email, storage or scanner credentials. No public app domains until access controls and synthetic-only test users have been reviewed. Dockerfile.web accepts the specialist feature flag at build time. Verify migration and compilation logs before runtime testing.

## Staging migration checkpoint
Fresh migration replay failed. See [staging migration runbook](zakatech-emr-staging-migration-runbook.md). A guarded staging-only schema bootstrap permits functional testing independently of migration repair, but migration validation remains a release blocker.
