# Clinical regression checkpoint

The dependency remediation candidate run 48715245661 had completed lockfile generation, npm ci and re-audit, with build checks still in progress when this checkpoint was prepared. No lockfile changes accepted yet.

The integration clinical regression workflow initializes a disposable PostgreSQL 18 container from the validated frozen baseline (checksum required), compiles the backend and tests actual HTTP endpoints with synthetic data. Checks include fracture creation/update and linked patient validation, orthopaedic assessment upsert and locked-note rejection, physiotherapy session/history/queue and score validation, implant receipt/use and simultaneous stock decrement protection, ANC booking/retrieval and gender/role validation. It cannot connect to live hospital databases; no production secrets or deployments are involved. Test fixtures remain only in the ephemeral job database, destroyed with the CI service.

This is API-level regression coverage, not a complete browser or clinical workflow test. Patient registration, triage, medication dispensing, billing, theatre workflow, inpatient management and remaining maternity paths require expanded coverage. Legacy upgrade and security gates remain open. No production changes.
