# Cloud launch decision • 17 December 2026 (updated by Claude after PR #85)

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

1. **Public registration and sessions.** PR #85 (email verification and registration limits) is merged and deployed on staging. The proxy boundary is confirmed: Railway replaces client-supplied addresses. The intermittent HTTP 500 was pool exhaustion and is fixed (PR #87). Cloud refresh tokens are hashed (PR #89). Real email delivery, creation only after verification, the separate password setup email and duplicate review were verified end to end on 17 December. Remaining: move throttles and pending codes to shared storage before running more than one replica; close findings from an independent security review before real data. CAPTCHA stays deferred by the owner.
2. **Commercial acceptance.** Prices decided 19 Dec 2026 and live on staging: Basic, Standard and Premium, setup ₦300k/₦400k/₦500k, monthly ₦100k/₦150k/₦200k, modules by plan, 14-day trial, monthly billing (PR #112). Remaining: browser check of the plan menus and upgrade, plus billing wording. Use a disposable hospital to exercise the administrator payment banner, renewal and expiry. Preserve Cedar Vale dates. Do not count a patient receipt as a subscription payment.
3. **Operational readiness.** Agree the scope and secure delivery of a full hospital export. The administrative export excludes clinical records. Assign support and incident contacts, test production alerts, document rollback and rehearse recovery in isolation.
4. **Separate production.** With owner approval, provision Cloud with its own database, credentials, domain and monitoring. Verify hospital isolation, sign-in, invitation delivery and billing configuration before approving a first customer. The operator currently uses the sandbox connector. Changing keys alone cannot enable live payments.
5. **Supervised pilot.** Get clinical sign-off for workflows the first hospital will use. Reuse prior evidence and test only remaining gaps or changed behavior. Record results and incidents before expanding.

## Deployment constraints

Keep emr-frontend while Google operator sign-in, verification and historical enrollment links depend on it. Keep cloud-staging-init disarmed outside intentional maintenance. Do not reuse staging secrets, data or operator sessions in production. Do not change client-horama for Cloud launch work.

## Release evidence

[PR #83](https://github.com/zakatechsoftwares/horama-emr/pull/83) from `codex/cloud-registration-routing-20261217` merged into `saas-platform` at ce9fe0f. Reception follows the saved visit status for cashier and triage messages. Only the zero-price Self-service sign-up placeholder is relabelled in the registration selector. The catalogue and prices remain unchanged. Both local registration tests passed. Local monthly checkout with simulated provider responses covered expired links, redirects, underpayment, exact payment and repeat visits. No provider was contacted for this test.

All four [CI jobs](https://github.com/zakatechsoftwares/horama-emr/actions/runs/50053381168) passed after rerunning isolation. The intermittent HTTP 500 at cloud/tests/staging-http.cjs line 35 was Prisma P2028 pool exhaustion; fixed by PR #87 on 17 December.

Railway cloud-horama-web f72ec08f succeeded on staging. Browser verification of the corrected registration wording remains open. No additional fictional patient was registered.
