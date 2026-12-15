# Staging migration failure and isolated functional testing

## Verified evidence
First backend deployment 3cbc34c8-f670-4bc5-975b-6ad0d11f5274: Docker image built, Prisma 5.22 client generated and schema validated. On a fresh PostgreSQL instance, 9 migrations applied before migration 20260818152525_anc_pelvic_assessment_postnatal_condition_fields failed with PostgreSQL 42P01: relation "anc_pelvic_assessments" does not exist (Prisma P3018). Subsequent startup attempts fail with P3009. The initial migration does not create this table. Frontend deployment 09adee65-4d67-41b0-a2e8-4f2904d42451 passed build and /login health check, generating 114 static pages.

## Non-destructive staging workaround
Preserve public schema, failed migration ledger and logs. Create a separate staging_runtime schema in the SAME isolated staging database for synthetic-only functional tests. Use the guarded staging-database-url.cjs helper, then prisma validate and prisma db push --skip-generate; no --force-reset or --accept-data-loss. Never use db push in production or treat this as a successful migration-chain test. Production startup continues to use migrate deploy.

## Release blocker
Recover the historical ANC table-creation migration(s) from Git history and reconcile all migrations in chronological order. Check actual migration checksums and schema drift on each production lineage using authorized read-only inspection before preparing any repair. Verify a complete migration replay on a fresh disposable database and a representative sanitized legacy database, with no manual resolution unless the exact SQL effects are verified. Do not rewrite applied migrations or mark missing DDL applied. This blocker remains open even if staging_runtime boots.

## Security
Keep staging services private; no production credentials or real patient data. Dependency audit reported high/critical issues; review dependency advisories and upgrade safely before public access. Browser API URL currently uses private networking and requires a protected access/proxy configuration before end-to-end browser testing. Do not seed default/shared production passwords.
