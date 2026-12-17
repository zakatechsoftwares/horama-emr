# Cloud launch decision • 17 December 2026

**Keep Cloud on staging with fictional records.** The next milestone is one supervised hospital pilot. Live payments and real patient onboarding have not been approved. Enterprise remains separate.

## Evidence already collected

| Area | Result and scope |
| --- | --- |
| Onboarding | Cedar Vale received administrator and staff setup emails. Its users completed registration, triage, consultation, billing and an outpatient prescription. See [handover](HANDOVER.md). |
| Hospital subscription | On 15 December, fictional-self-01 paid the ₦500,000 setup fee and ₦1,200 first month in the Monnify sandbox. Access became active through 16 January 2027. These were test amounts. They do not establish launch pricing. |
| Expiry and renewal | A separate expired demo retained read access and refused changes with HTTP 402. Automated checks exercise renewal boundaries. The administrator’s in-app payment entry point and a subsequent provider renewal remain unverified together. |
| Maternity | Cedar Vale verified delivery, transfer to P1, preserved notes, prescription and zero balances. Stop the repetitive walkthrough here. Both patients remain admitted. The two inpatient medication orders have no confirmed dispensing or administration. Automated discharge and history checks are separate evidence. |
| Recovery and performance | The 16 December handover records a staging restore with 205 tables and 819 policies and a 20-user load test. Recheck recovery against the future production environment. |
| Cloud restrictions | Keep Cloud text-only. No fingerprint capture, saved attachments or clinical file bucket. Confirm browser upload refusal and printing during acceptance. |

## Remaining work in order

1. **Public registration and sessions.** Review pending PR #85 for email verification and registration limits. Confirm the proxy boundary and monitor abuse. The owner deferred CAPTCHA on 17 December. Review payment and refresh token storage, session durability and throttling across restarts. Close findings from an independent security review before real data.
2. **Commercial acceptance.** Owner confirms plan prices, setup fee, trial terms and customer-facing billing wording. Use a disposable hospital to exercise the administrator payment banner, renewal and expiry. Preserve Cedar Vale dates. Do not count a patient receipt as a subscription payment.
3. **Operational readiness.** Agree the scope and secure delivery of a full hospital export. The administrative export excludes clinical records. Assign support and incident contacts, test production alerts, document rollback and rehearse recovery in isolation.
4. **Separate production.** With owner approval, provision Cloud with its own database, credentials, domain and monitoring. Verify hospital isolation, sign-in, invitation delivery and billing configuration before approving a first customer. The operator currently uses the sandbox connector. Changing keys alone cannot enable live payments.
5. **Supervised pilot.** Get clinical sign-off for workflows the first hospital will use. Reuse prior evidence and test only remaining gaps or changed behavior. Record results and incidents before expanding.

## Deployment constraints

Keep emr-frontend while Google operator sign-in, verification and historical enrollment links depend on it. Keep cloud-staging-init disarmed outside intentional maintenance. Do not reuse staging secrets, data or operator sessions in production. Do not change client-horama for Cloud launch work.

## Release evidence

[PR #83](https://github.com/zakatechsoftwares/horama-emr/pull/83) from `codex/cloud-registration-routing-20261217` merged into `saas-platform` at ce9fe0f. Reception follows the saved visit status for cashier and triage messages. Only the zero-price Self-service sign-up placeholder is relabelled in the registration selector. The catalogue and prices remain unchanged. Both local registration tests passed. Local monthly checkout with simulated provider responses covered expired links, redirects, underpayment, exact payment and repeat visits. No provider was contacted for this test.

All four [CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50053381168) passed after rerunning isolation. Investigate the intermittent HTTP 500 at cloud/tests/staging-http.cjs line 35 before production. One of twelve concurrent clinical reads in the isolated two-hospital portal rehearsal returned a generic error. This also occurred on PR #67. Capture a sanitized server error category in the disposable rehearsal and repeat the same load without weakening tenant or response assertions. Root cause unresolved.

Railway cloud-horama-web f72ec08f succeeded on staging. Browser verification of the corrected registration wording remains open. No additional fictional patient was registered.
