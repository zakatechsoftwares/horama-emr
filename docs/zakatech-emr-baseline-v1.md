# Zakatech EMR — new-installation baseline candidate

## Historical evidence
The initial maternity implementation (7b0a9539215c0dc5987707735b38e12c95e12f03), ANC redesign (af83351e73c8418966b4059369e688a98a392d41) and subsequent ANC refinement (52442af24c068b05b5f582d4da74d093c5381f3c) changed schema.prisma but did not add migration SQL in those commits. Later commit b276070358ff893726f1257762c8979ce520369b added ALTER TABLE for anc_pelvic_assessments; fresh replay failed with 42P01. Previous commit d4a0292d6e65d5980039483349caffc0e53ee44d also documents direct SQL changes and migration drift in a live deployment. This evidence is consistent with gaps in the historical migration chain; it is not an exhaustive history audit.

## Separate candidate lineage for fresh installations
Freeze the 103-model schema in prisma/baseline-v1/schema.prisma. Generate a candidate initial SQL migration using the installed Prisma 5.22.0 CLI and its migrate diff from empty to the frozen datamodel. The staging-baseline-check.cjs script applies that candidate with migrate deploy to staging_baseline_v1, repeats deployment, checks the migration ledger and checksum, verifies required tables and tests Prisma schema drift against the active datamodel. Only the isolated staging project is allowed. It does not touch public or staging_runtime. On failure, leave evidence intact, do not reset or mark applied.

This is a candidate, not the approved production migration lineage. No checked-in immutable SQL artifact or future migration deploy configuration yet; generate and review the SQL, commit it with its checksum and lock file, inventory non-Prisma DDL, data migrations, triggers, functions, constraints and extensions from the legacy migration files, and confirm equivalent behavior. The baseline is single-tenant and is not the future Cloud tenant schema. New Cloud platform database will be provisioned once; hospitals in it will be onboarded by tenant creation, not separate schema initialization.

## Existing deployments
Do not switch existing clients to this baseline, modify applied migration files, run db push, delete records or mark migrations applied. First inspect each lineage's schema and migration ledger read-only, reconcile divergence, test on authorized sanitized clones, verify backups and approve a specific upgrade plan. Until then the legacy chain failure remains a release blocker.

## Staging test status
Deployment d66491c4-934a-4bf0-8dcb-d015833ae0ca returned SUCCESS; runtime logs show [staging smoke] PASS for health, four role logins, specialist reads, denied access and invalid input. No full clinical or browser workflow validation yet.
