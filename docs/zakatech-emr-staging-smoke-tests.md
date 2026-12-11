# Specialist staging smoke tests

On 2026-12-10, Railway reported SUCCESS for all three staging services. The backend initialized staging_runtime with db push; its original migration history is still broken. Git history includes d4a0292d6e65d5980039483349caffc0e53ee44d documenting an earlier manual production SQL change and migration failure. This strengthens the need to reconstruct and test historical migrations rather than marking them applied.

Restrict specialist read APIs to clinical roles or inventory administrators as appropriate. This is an initial least-privilege policy for single-tenant staging, subject to clinical review. It is not patient-level or tenant-level authorization. No unrelated hospital branches were changed.

The staging-smoke.cjs script checks four temporary synthetic staff logins, anonymous and cashier denial, allowed specialist reads, and invalid write requests. It uses an isolated localhost child backend and removes only its own temporary users, refresh tokens and audit records. It runs only in the explicitly identified staging project and staging_runtime schema. No actual patient data or external credentials. A successful smoke test is not a full clinical regression or migration test.

Remaining: migration reconstruction/rebaseline strategy with checksum verification, clinical create/update and concurrency tests, patient-level access review, dependency remediation, protected browser routing, full workflows, and eventual main PR. Do not merge or deploy to existing customers yet.
