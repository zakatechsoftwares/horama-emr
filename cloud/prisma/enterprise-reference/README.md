# Enterprise reference schema for the Cloud database

The Cloud database (`cloud_emr`) was generated from the Enterprise schema on `integration/super-main`
(103 models, baseline-v1). Cloud's app is client-horama's code, whose own schema
(`packages/emr-backend/prisma/schema.prisma`, 95 models) is a strict subset of it.

These files are frozen copies taken from `ops/cloud-staging-google-invite` at `2bb7e13`, so the Cloud
SQL generator (`cloud/scripts/generate-tenant-schema.cjs`) and the model inventory test
(`cloud/tests/model-inventory.cjs`) do not depend on whichever app code sits in `packages/`.
Change them only together with a Cloud SQL migration.
