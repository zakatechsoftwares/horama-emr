# Subscription renewal emails — Cloud staging candidate

This is a Cloud-only operator worker, using the existing operator's Resend integration and five-minute scan; no new service, payment gateway or Enterprise changes. The explicit migration `staging-qa/20261225_horama_renewal_reminders.sql` requires owner controls and allows only the staging/CI databases. It is not part of automatic bootstrap.

The operator must have both overview and billing permission, take responsibility for a self-service hospital where necessary, confirm the current active administrator email and record opt-in in Hospital directory → Management → Renewal emails. A changed owner identity or email automatically invalidates the previous consent until confirmed again. Disable stops future claims. The audit shows accepted, failed, claimed and unknown outcomes for hospitals under that operator's responsibility. A provider-accepted email is not proof of inbox delivery.

All sends are off by default. Only when the owner has approved a controlled email pilot, configure `CLOUD_RENEWAL_EMAIL_MODE=send` on the existing Cloud operator service, with `RESEND_API_KEY` and the existing `CLOUD_INVITE_FROM` (or explicitly set `CLOUD_RENEWAL_FROM`). Each hospital must separately opt in. Leave this switch off on first rollout; use synthetic CI mail responses and an explicitly opted-in fictional hospital for any subsequent staging provider test. Do not copy patient data or secrets to the notification ledger.

Current paid-month events, calculated from the exact subscription end timestamp:
- 7 days: remaining time greater than 3 days and at most 7 days.
- 3 days: remaining time positive and at most 3 days.
- Expiry: due until the last 24 hours of the seven-day grace period.
- Grace ending: 24 hours before the exact cutoff.
- Grace ended: first 24 hours after cutoff. No ancient overdue notices or catch-up bursts.
- Actual administrative suspension: last action is suspension, facility still suspended, action after opt-in within the past 24 hours.
- Renewal recorded: current subscription matches a non-superseded invoice and corresponding receipt recorded after opt-in within the last 24 hours. Includes manually attested receipts; not a claim of independent bank verification.

All messages use the canonical hospital administrator login path, exact WAT dates, no payment tokens, no clinical data, no direct charges, no billing mutations. The ordinary seven-day grace is read-only and remains read-only afterward unless a separate suspension blocks access. A complimentary grant may restore full access without paying the invoice. Trial/setup/first-payment reminders are a separate follow-up; these automated timing reminders only cover current paid monthly subscribers.

The database claims a unique hospital/milestone/due-date (or receipt/action UUID) before sending. Repeated or concurrent scans cannot claim the same event; no automatic retries after a possible mail acceptance. A 4xx other than timeout is failed; transport errors, 5xx, timeout and an abandoned claim require review. The stable provider idempotency key adds protection. Preference and current subscription/owner are rechecked during the atomic claim under the existing advisory locks; email already in flight cannot be recalled after a subsequent change. Failed/unknown attempts are visible to the operator; do not blindly resend. No patient or personal data are written to logs. Preference changes are append-only and delivery state can only transition once from CLAIMED.

Rollout: review exact CI head, native backup and private restore rehearsal with security and financial/hospital hashes before applying the reviewed migration to staging; disarm helper and then deploy application. Existing code is compatible with a missing migration. Do not enable actual mail sending during rollout or exercise on real hospitals. 
