# Zakatech EMR — branch audit checkpoint

Owner: Zakatech Software. Audit baseline: integration/super-main at f7869961a828ff5a6676e6c00a76966b884cf39b.
Purpose: preserve existing production clients while building a reusable master.

## Git history comparison
The following values are source branch commits ahead / behind the integration baseline. GitHub compares from the common ancestor, not a direct snapshot diff.
- main: 0 / 4; 0 returned files.
- sample: 69 / 38; 212 returned files.
- client-horama: 34 / 283; 187 returned files.
- client-al-ameen: 188 / 409; 300 returned files.
- client-al-barka: 192 / 409; 300 returned files.
- ccr-e5e7acdc-vptrpn: 33 / 37; 186 returned files.
- claude/github-actions-setup-ut9e48: 1 / 621; 1 returned file.

The 300-file responses are potentially truncated. Do not interpret added/removed labels as proof of current file absence or presence. No wholesale branch merges.

## Schema checks
The integration baseline contains 103 models. Both Al-Ameen and Al-Barka contain 103; sample, Horama and the ccr branch contain 95. No model name in these five source schemas is absent from integration. The integration branch preserves main's registration service category, corporate beneficiary details and invoice format, labour/theatre linkage and extended antenatal documentation. The source-only lines of the Al-Barka schema are older versions of comments/fields already represented in main. Model coverage is not proof of migration compatibility or complete clinical functionality.

## Direct file checks
Identical content (Git blob SHA) verified for:
- Al-Ameen: scan-link revocation script, callPatient, lab grouping by patient/date, Voluson relay entry point, doctor and nurse discharge summary pages, implant and fracture controllers, orthopaedic assessment controller, investigations controller, auth controller, document verification controller.
- Al-Barka: staff-performance dashboard, family-detail component, patient debt helper, visit progress service, operation note form, physiotherapy controller.
- sample: newborn chart, paediatric dosing component, admissions controller.
- Horama: immunizations controller, theatre controller, settings controller.

Differing files reviewed:
- Al-Barka billingController: integration retains service category for the ICRC invoice layout. Keep integration version.
- Al-Barka service analytics: integration additionally supports REGISTRATION; keep integration version.
- Old Claude branch nurse transfusion page: integration retains Date/Time column and correct six-column spans; no port.
- Al-Barka usersController: missing PHYSIOTHERAPIST staff ID prefix PHY in integration; port prefix.
- Sample backend entry point: integration includes new specialist routes and stock-alert cron; retain integration version.
- Al-Ameen login: line sets match integration; no wholesale replacement.
- Sample seedPitchDemo and seedSampleData: absent from integration, intentionally remain demo-only. Do not introduce synthetic seeding to production startup.

## Safety decisions
Require explicit DEPLOYMENT_MODE=SINGLE_TENANT and ENABLE_SPECIALIST_MODULES=true for specialist API routes, cron and creation or assignment of the physiotherapist role. Frontend uses NEXT_PUBLIC_ENABLE_SPECIALIST_MODULES=true in an isolated build. Flags are not substitutes for API authorization or tenant isolation.
No production branch, DB, hosting configuration or service is changed.

## Open gates
- Full direct snapshot inventory beyond capped comparisons and targeted checks, including remaining modified files, dependencies, migrations, configuration, integration hooks, and client-specific branding.
- Review read/write authorization for specialist routes, patient linkage and encounter locking, implant stock concurrency, role maps, WebSockets, upload/export/backup behavior. Verify server-side permissions; front-end gating alone is not sufficient.
- Execute TypeScript builds, Prisma validate/generate, migration tests on fresh disposable and representative sanitized legacy databases; clinical regression tests for existing workflows plus specialist workflows, negative authorization tests.
- Confirm all CI and deployment triggers (including hosting outside accessible Railway projects) before creating a production-bound PR or merging main.
- Design the tenant-aware common foundation only after the above gates; do not enable shared-database SaaS until isolation tests pass.

This is a targeted repository audit checkpoint, not an exhaustive file-by-file audit or a test report. No builds or migrations have run.
