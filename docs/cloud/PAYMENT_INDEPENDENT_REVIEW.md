# Independent security review — hospital-owned payments (PR #92)

| | |
|---|---|
| Reviewer | Claude (independent of the author, Codex) |
| Date | 26 December 2026 |
| Repository | `zakatechsoftwares/horama-emr` |
| PR | #92 "Cloud: tenant-owned payment providers" (draft) |
| Branch | `codex/cloud-merchant-payments-20261217` |
| Reviewed commit | `e0f3a895` (base `saas-platform` at `bb988eb7`, branch up to date) |
| CI at reviewed commit | All four jobs passed: empty-cloud-bootstrap, cloud-web-check, isolation, access-http (run 51971624030) |
| Method | Read-only code review of all 80 changed files, the five records listed below, and the CI wiring. No code run against any database, no provider calls, no credentials, no deployment, no change to Codex's branch. |

Records read first: `HANDOVER.md` and `PROJECT_STATUS.md` (main), `MERCHANT_PAYMENTS.md`, `PAYMENT_SECURITY_REVIEW.md` and `PAYMENT_PILOT.md` (PR branch).

This is a code review, not a penetration test, a PCI assessment or a provider attestation.

## Decision

| Use | Recommendation |
|---|---|
| Isolated hospital-owned TEST account pilot | **Conditional GO.** Run it only after H2 and M1 are fixed (or M1 is mitigated by keeping the endpoint unpublished during the session), and only under the conditions in "Pilot conditions" below. |
| Live patient payments | **NO-GO.** Four High findings (H1–H4) block live use. No live code path exists today, which is correct. |

Overall the draft is careful. Tenant binding, encryption, signature checks, independent verification, replay protection and the separation from Zakatech subscription billing are well built and well tested. The gaps are mostly the things a live system needs and a sandbox does not: real returns, durable failure handling, key management and provider least privilege.

## Findings

Line numbers refer to commit `e0f3a895`.

### Critical

None found.

### High

**H1. Refunds, reversals and settlement are simulations; returns do not touch the bill or the receipt.**
- Files: `packages/emr-backend/src/controllers/cloudPilotFinance.ts` 76–86; `cloud/sql/142_horama_pilot_finance.sql`; `cloud/sql/139_horama_sandbox_events.sql`; `packages/emr-backend/src/controllers/cloudMerchantController.ts` 201–229.
- What happens: a refund or reversal adds a row to `horama_pilot_finance` or `horama_sandbox_events`. The invoice stays PAID, the payment and receipt are unchanged, no provider refund is requested and nothing reopens clinical clearance. Settlement "MATCH" is the accountant typing statement figures. A single accountant can record a return with no second approver.
- Impact (live): the books would show income the hospital has given back; a patient refunded by the provider would still show as paid; no segregation of duties on money going out.
- Fix before live: a return workflow that (a) is requested by one role and approved by another, (b) calls the provider's refund API with a scoped key or is recorded only against a provider-issued refund ID verified server-side, (c) posts an atomic reversing entry to the payment, invoice balance and receipt, and (d) reopens queue clearance where needed. Settlement should be compared against a provider settlement report or API, not typed figures.

**H2. A verified payment that fails to post has no durable review state; the webhook loops.**
- Files: `packages/emr-backend/src/services/cloudInvoiceCollection.ts` 94–127 (and `collectInvoice` 29); `packages/emr-backend/src/controllers/cloudMerchantWebhookController.ts` 24–31; `packages/emr-backend/src/controllers/cloudMerchantWebhookRouter.ts` 41–47.
- What happens: the receipt commits in its own transaction. `postBoundTestInvoice` then runs a second transaction. If posting throws (for example the bound cashier was deactivated, so `activeCashier` throws, or any other `CollectionError`), the whole posting transaction rolls back, the order is not marked `review_required`, and the router returns 503. The provider redelivers; each redelivery takes the same path and fails again. `recoverPilotPosting` fails the same way. Only the balance-mismatch branch (110–119) sets a hold.
- Impact: money is collected and verified but the bill stays unpaid with no visible flag. In live use the patient could be asked to pay twice.
- Fix: catch posting failures, record a durable hold with a reason code (for example `CASHIER_INACTIVE`, `INVOICE_CHANGED`, `POSTING_ERROR`) in a separate transaction, return 200 to the provider once the hold is stored, and surface holds on the administrator and accountant screens. Add a test for each failure reason.

**H3. Key and factor management is not ready for live credentials.**
- Files: `packages/emr-backend/src/services/cloudMerchantCredentials.ts` 10–13, 17–32; `packages/emr-backend/src/services/cloudMerchantMfa.ts` 6–16.
- What happens: one environment variable (`CLOUD_MERCHANT_ENCRYPTION_KEY`) encrypts every hospital's credentials, with a fixed `v1` envelope and no key ID, so the key cannot be rotated without re-entering every credential. Every administrator's TOTP seed sits in plaintext in a second environment variable (`CLOUD_MERCHANT_FACTORS`) in the same service. Anyone who can read the API service's variables gets both the decryption key and every second factor. Revoking a factor means editing the variable and redeploying every replica.
- Impact (live): a single leak of service variables exposes all hospitals' payment credentials and defeats MFA at the same time.
- Fix before live: add a key ID to the envelope and support re-encryption under a new key; keep the encryption key in a secrets manager or KMS; move TOTP seeds out of environment variables into encrypted per-user storage (encrypted under a different key from the credentials) with an audited enrollment and revocation flow that does not need a redeploy.

**H4. Provider least privilege cannot be proven, so stored credentials can do more than collect.**
- Files: `packages/emr-backend/src/services/cloudMerchantCredentials.ts` 77–86, 90–116; `packages/emr-backend/src/services/cloudMerchantCheckout.ts` 65–97.
- What happens (already acknowledged in `PAYMENT_SECURITY_REVIEW.md`): Flutterwave secret keys are full-access; Paystack restricted-key scopes are not checked and can be changed later in the dashboard; a Monnify API key and secret can call disbursement APIs; Moniepoint scope checks rely on its introspection response.
- Impact (live): a leaked credential (see H3) or a code bug could move hospital money out, not just collect it.
- Fix before live: per provider, obtain provider-confirmed collection-only access (or a dedicated collection-only sub-account), verify scope at connection time and periodically, and refuse connection otherwise. Keep Flutterwave and Monnify sandbox-only until this is proven.

### Medium

**M1. The public webhook endpoint has no rate limit.**
- Files: `packages/emr-backend/src/controllers/cloudMerchantWebhookRouter.ts` 19–37; `packages/emr-backend/src/index.ts` (mount before the JSON parser and subscription gate).
- Each unauthenticated request does a hospital lookup, a database read and an AES decrypt before the signature is checked. The random endpoint UUID stops guessing, but a known URL can be flooded and the database is the shared tenant database.
- Fix: per-IP and per-endpoint rate limits in front of the route (memory plus a durable or edge limit across replicas), and a small cache of "unknown endpoint" results. For the pilot, do not publish the URL beyond the provider dashboard.

**M2. Provider-posted payments are attributed to the cashier.**
- Files: `packages/emr-backend/src/services/cloudInvoiceCollection.ts` 72 and 121–123.
- The payment row created from a signed provider notification records `processedById` = the cashier who created the link. The audit trail cannot tell a cashier-recorded payment from a provider-confirmed one except through the separate pilot order table.
- Fix: record provider provenance on the payment itself (method `PAYMENT_LINK` plus provider, transaction ID and a system actor or a `source=PROVIDER_WEBHOOK` column), and keep the cashier as "link created by".

**M3. Review holds have no release path and block the invoice.**
- Files: `packages/emr-backend/src/services/cloudCashierCheckout.ts` 30–37; `packages/emr-backend/src/services/cloudInvoiceCollection.ts` 108, 149.
- Any earlier order for the invoice that is not PENDING (REVIEW, held, ambiguous initialization) makes every later checkout fail with "needs review", and recovery excludes held orders. There is no screen or API to resolve a hold.
- Fix: an administrator resolution action (with password and authenticator) that records the outcome (posted manually after checking the provider, refunded, or cancelled) and frees the invoice.

**M4. Tenant isolation rests on a session setting the restricted role can change.**
- Files: pre-existing Cloud design (`cloud_core.context_hospital()` reads `zakatech.hospital_id`); used by every PR #92 table policy, e.g. `cloud/sql/126_horama_merchant_connections.sql` 27–32.
- The restricted API role can run `SET zakatech.hospital_id`, as the CI tests themselves do. All PR #92 queries are parameterized tagged templates and no `$queryRawUnsafe` is added, so this is defence in depth, not an open hole. There is also no database-level split between cashier, accountant and administrator rights on payment tables; that is enforced only in route code.
- Fix (platform-wide, not only PR #92): consider a signed or `SECURITY DEFINER`-set context that the role cannot overwrite, and keep a lint check that bans unsafe raw SQL.

### Low

**L1.** Manual "Check provider status" (`cloudMerchantController.ts` 242–255) has a 60-second per-transaction limit but no per-administrator or per-hospital cap, so one session can trigger many provider calls across 100 transactions. Add a per-hospital limit.

**L2.** The quota for password-plus-code confirmation (10 per 15 minutes, successes included, `cloudMerchantController.ts` 38–74) is shared by enrollment, connection changes and disconnect. Someone with a stolen session but no password can exhaust it and block the real administrator from disconnecting for 15 minutes. The TOTP window is 0 (`cloudMerchantMfa.ts` 25), so slight clock drift fails. Document provider-side revocation as the emergency route and consider a window of 1 with the existing replay counter.

**L3.** Legacy payment routes are blocked with a denylist regex (`paymentsController.ts` 42–46, `/moniepoint|whatsapp-link/`). It covers every current route, but a future legacy route with another name would not be blocked. Prefer an allowlist of Cloud-permitted payment routes.

**L4.** The shared cashier payment code was refactored (`finishCashierPayment`, `paymentsController.ts`). Enterprise behaviour looks unchanged, but this file is shared with client-horama; it must not be ported there without the Enterprise payment regression tests.

**L5.** Accountant statement entry accepts only numeric transaction IDs (`cloudPilotFinance.ts` 71), which does not fit Monnify references. Fine for the Paystack/Flutterwave pilot; fix before Monnify reconciliation.

**L6.** Stale comment: `decryptMerchantSecret` says "No route reads or returns the plaintext" (`cloudMerchantCredentials.ts` 24); checkout and webhook routes now decrypt (correctly, server-side only). Update the comment.

**L7.** The verify route reserves a confirmation attempt before checking `sandboxOnly` (`cloudMerchantController.ts` 321–324). Minor; check cheap inputs first.

## The twelve review areas

| # | Area | Conclusion |
|---|---|---|
| 1 | Tenant isolation and database permissions | Strong. Every new table has forced RLS, composite tenant foreign keys, least column grants and append-only audit tables; two-tenant tests run as the restricted role. See M4 for the platform-level caveat. |
| 2 | Credential encryption and exposure | Good for sandbox: AES-256-GCM, random IV, AAD binds hospital, provider and purpose; no route returns credentials; responses and errors are sanitized; form fields are password type with autocomplete off. Not live-ready: H3. |
| 3 | Administrator authentication, MFA, recovery | Every sensitive write needs active ADMIN/PROPRIETOR, password and a fresh TOTP code, rechecked at commit (role or password change invalidates). Enrollment needs password and code; replay counter prevents code reuse. Recovery is owner-led with no password-only fallback, which is right. Operational weaknesses: H3, L2. |
| 4 | Provider integration safety | Fixed provider hosts, no redirects, 10-second timeouts, hosted checkout only (no card data), exact checkout URL hosts, Paystack test domain re-proved before every call, test-key prefixes enforced. Moniepoint POS is connection-only. Live blocked by H4. |
| 5 | Webhook authentication and verification | Correct. Raw-body checks: Paystack `Paystack-Signature` HMAC-SHA512 with `whsec_` secret and a 300-second timestamp (matches Paystack's current documentation); Flutterwave V3 `verif-hash` compared in constant time; Monnify webhooks disabled because its sandbox does not sign them. Every notification is only a hint: amount, currency, reference and transaction ID are independently fetched from the provider. Gap: M1. |
| 6 | Duplicates, concurrency, replay | Strong. Row locks, advisory locks, unique request IDs, unique provider transaction IDs per hospital, a tenant-wide normalized reference reservation across invoice, family and wallet ledgers, and connection-version checks at commit. Replays return the existing receipt. |
| 7 | Invoice posting, partial payments, HMO, clinical clearance | Pilot posting is deliberately narrow: out-of-pocket, `CI-` prefixed, no encounter, full balance only, and changed balances are held. HMO pending coverage is excluded from patient liability in the manual path. Partial online payment, HMO, family, wallet and encounter-linked posting are not implemented. Gaps: H2, M2, M3. |
| 8 | Settlement, refunds, reversals, accountant rights | Accountant access is tenant- and role-checked with revision guards against stale tabs, but everything is a simulation. Blocking for live: H1. |
| 9 | Failed payment recovery and audit trails | Ambiguous initialization is never retried; pending orders are flagged after 15 minutes; recovery needs password and code, is rate-limited and logged. Gap: H2 (failures that are not balance changes leave no hold). |
| 10 | Separation from Zakatech subscription collections | Clean. Hospital credentials live in their own encrypted tables; the operator and subscription Monnify code and keys are untouched (no changes under `cloud/server`); the shared Moniepoint/Monnify service is blocked on Cloud. |
| 11 | Protection of Enterprise hospitals | Changes are behind `cloudMode` or Cloud-only migrations; the PR targets `saas-platform` only. Keep it out of client-horama and sample unless separately reviewed (L4). |
| 12 | Readiness for an isolated TEST pilot | Close. Pilot-only migrations 141, 142, 144, 145 refuse to install outside `zakatech_cloud_ci` or `zakatech_cloud_payment_pilot`, and posting requires the pilot database, the pilot login and the pilot hospital UUID together. Needs H2 and M1 first. |

## Missing tests

1. Posting failure after a verified notification for each cause (inactive cashier, invoice changed, database error) leaves a durable hold and returns 200 (H2).
2. Webhook flood behaviour: requests per second to a known and an unknown endpoint, with and without a valid signature (M1).
3. Factor revocation and seed change taking effect on every replica; behaviour after a redeploy with a removed factor (H3).
4. Encryption key rotation: credentials stay readable after re-encryption, old envelopes are rejected after cut-over (H3).
5. A real provider sandbox run per provider with hospital-owned test accounts (already a known open gate).
6. Returns: a refund or reversal changes the invoice, payment, receipt and clearance consistently (H1, once built).
7. Hold resolution by an administrator, and that a resolved hold frees the invoice for a new checkout (M3).
8. A cashier, an accountant, a deactivated administrator and hospital B each blocked from every `/api/cloud/merchant-connections` route (partly covered; extend to the recover, simulate and webhook configuration routes).
9. Grace and suspension: callback writes refused in read-only grace, accepted again after renewal, with no lost receipt (documented in the pilot plan; add an automated case).

## Unresolved risks

- No hospital-owned TEST account has been used yet, so no real provider behaviour is proven.
- Provider scopes (H4) depend on provider decisions outside this codebase.
- Moniepoint POS has no terminal proof.
- The whole design assumes the API process and its environment are trusted (H3, M4).
- Monnify can only be checked by manual status query in sandbox.

## Pilot conditions (for the Conditional GO)

1. H2 fixed and tested; M1 fixed, or the endpoint kept unpublished except in the provider dashboard for the session.
2. A private database named `zakatech_cloud_payment_pilot`, fictional hospitals A and B, fictional patients only, never shared staging.
3. Factors provisioned privately by the owner; each administrator's code tested before the session.
4. The hospital enters its own TEST keys; no assistant sees or types them; screen recording and request logging off.
5. Paystack and Flutterwave only for cashier checkout; Monnify by manual status check; Moniepoint POS blocked without a terminal.
6. Owner supervises, follows `PAYMENT_PILOT.md`, records redacted evidence, then disconnects and has the hospital rotate its test keys.

## Recommended order for Codex

H2 → M1 → M3 → M2 for the pilot; then H1, H3, H4 before any live discussion; Low items when convenient. Please record each fix as a new entry in `HANDOVER.md`, citing the finding ID, so the reviewer can re-check exactly those lines.

## Recheck — 26 December 2026, 17:55 WAT

Reviewer: Claude. Commit rechecked: `ba9812fa` (H2 `aa05cdc7`, M1 `2a9f9bf4`, M3 `2297b88f`, M2 `ba9812fa`). All four CI jobs passed on `ba9812fa`. Read-only; no change to the PR branch.

| Finding | Status | Notes |
|---|---|---|
| H2 posting failure leaves no hold | **Resolved** | `cloudInvoiceCollection.ts` 127–147: a failed posting is caught, a hold with a reason (`CASHIER_INACTIVE`, `INVOICE_CHANGED`, `POSTING_ERROR`, migration 146) is saved in a separate transaction tied to the signed receipt, and only then is the delivery acknowledged. If the hold cannot be saved, the error propagates and the provider retries. Holds show on the administrator and accountant screens. Tests cover inactive cashier, changed invoice and database rollback. |
| M1 webhook rate limit | **Partly resolved — new M1a** | Local per-IP and per-endpoint caps, a short negative cache and a shared database limiter (migration 147) now run before the tenant lookup, which bounds database work. But see M1a. |
| M3 holds cannot be released | **Resolved** | New `/sandbox/intents/:id/resolve` with password and authenticator (`cloudMerchantController.ts`, `cloudPilotResolution.ts`, migration 148). Outcomes MANUAL_POST (only with an existing POS or transfer payment whose reference is the provider transaction ID and whose amount matches), REFUNDED, or CANCELLED (only if no verified receipt). Closed orders are immutable by trigger, the invoice is freed for a new checkout, and late callbacks cannot post to a closed order. |
| M2 provider payments attributed to cashier | **Resolved (pilot)** | Migration 149 adds `payment_source`, `merchant_provider`, `provider_transaction` and `link_created_by` to payments, stamped by trigger only from a matching signed receipt, with `processedById` left empty; provider evidence is immutable and unique per provider transaction. Accountant screen shows "Provider webhook". |

### New and residual items from the recheck

**M1a (Medium). The webhook limiter keys on the proxy's address, so one sender can block every hospital's notifications.**
- File: `packages/emr-backend/src/controllers/cloudMerchantWebhookRouter.ts` 41, 43, 51.
- The API does not set Express `trust proxy`, so behind Railway `req.ip` is the edge proxy's address, not the caller's. Every request, from any provider or attacker, shares the same 180-per-minute IP budget per replica and the same shared database IP slot. Any request matching `/api/cloud/merchant-webhooks/<a>/<b>/<c>` counts, so the endpoint URL need not be known. Sustained junk traffic would make genuine provider notifications receive 429. Providers retry and manual status checks still work, so nothing is lost, but confirmations stall.
- Fix: key on the real client address. Railway overwrites `X-Real-IP` (already relied on by `cloud/server/signup-verification.cjs` and proven by the staging proxy check), or set `trust proxy` to exactly one hop. Add a test that a spoofed `X-Forwarded-For` cannot change the key and that one noisy address cannot exhaust another's budget.

**Low items**
- L8. Hold reason mapping is coarse: every `CollectionError` with status 403 becomes `CASHIER_INACTIVE` (`cloudInvoiceCollection.ts` 131). Acceptable; refine if other 403 causes appear.
- L9. A verified payment arriving after an order was CANCELLED is flagged "Late payment after cancellation — review required" but the closed order cannot be acted on in the app. Handle it outside the app for the pilot; add a path before live.
- L10. Printed receipts fall back to the signed-in user's name when `processedBy` is empty (`packages/emr-web/src/components/print/PrintableReceipt.tsx` 169), so a provider payment's printout would name whoever printed it. Show "Online payment (provider)" when `payment_source` is set.
- L11. Migrations 146 and 148 lack the explicit pilot-only database guard that 141, 142, 144, 145 and 149 have. They fail safely elsewhere because the pilot table is absent, but add the guard for consistency. Pilot install order: 141–145, then 146–149 (CI applies 148 before 146; both orders work).
- L12. Migration 149's trigger makes PAYMENT_LINK payment rows immutable. That is right; the H1 return workflow must add reversing rows, not edit payments.

### Updated decision

| Use | Recommendation |
|---|---|
| Isolated hospital-owned TEST account pilot | **Conditional GO once M1a is fixed** (keeping the URL unpublished does not help, because any matching path consumes the shared budget). The other pilot conditions above still apply. |
| Live patient payments | **NO-GO.** H1, H3, H4 open; M4 platform-wide. |

## Recheck of M1a — 26 December 2026, 19:50 WAT

Reviewer: Claude. Commit rechecked: `b403e753`. All four CI jobs passed. Read-only.

**M1a: Resolved.** `cloudMerchantWebhookRouter.ts` 42 now keys the limits on `webhookAddress()` (`services/merchantWebhookAddress.ts`). On Railway (`RAILWAY_ENVIRONMENT_ID` set) it uses only `X-Real-IP`, which Railway's edge overwrites; elsewhere it uses the socket peer. Forwarded chains, comma lists, zone IDs and invalid values become `unknown`; IPv6 is normalized. New tests show that 180 junk requests from one address do not block a second address behind the same proxy, that a spoofed `X-Forwarded-For` cannot reset a budget, and that exhausting the shared database counter for one address leaves others working.

Residual Low items:
- L13. The local limiter refuses new senders once its table holds 4096 unexpired entries (`cloudMerchantWebhookRouter.ts` `admit`), and IPv6 addresses are counted one by one rather than by /64 prefix. A sender with many addresses (an IPv6 range or a botnet) could fill the table and make every caller get 429 for up to a minute on that replica. Providers retry, so nothing is lost. Before live: group IPv6 by /64 and evict the oldest entries instead of refusing new ones, or put an edge rate limit in front.
- L14. Requests that reach the API over Railway's private network, not through the public edge, can set any `X-Real-IP`. Only services inside the project can do that; keep it that way.

Pilot condition added: before the session, confirm at the pilot's real public address that Railway overwrites a client-supplied `X-Real-IP` (as the staging proxy check did), as Codex's handover also asks.

### Decision after this recheck

| Use | Recommendation |
|---|---|
| Isolated hospital-owned TEST account pilot | **Conditional GO.** H2, M1/M1a, M2 and M3 are resolved. Run only under the pilot conditions above, including the `X-Real-IP` edge check. |
| Live patient payments | **NO-GO.** H1, H3 and H4 open; M4 platform-wide; L9, L10, L13 to fix before live. |

## Recheck of H1, H3, H4, L9, L10, L11, L13 — 27 December 2026, 05:20 WAT

Reviewer: Claude. Commit rechecked: `95ee3296` (six commits after `b403e753`). All four CI jobs passed. Read-only; no change to the PR branch.

| Finding | Status | Notes |
|---|---|---|
| H1 returns are simulations | **Resolved for Paystack, with residual H1r** | Migration 151 and `services/cloudMerchantReturns.ts`. The accountant requests a return against a Paystack refund ID made in the provider dashboard; a different administrator approves with password and authenticator (database `CHECK(approver<>requester)`). The app reads the refund back from Paystack (processed, test domain, exact amount, same transaction) and never initiates a refund. Approval posts a negative, immutable PAYMENT_LINK row with a CREDIT receipt, reopens the invoice balance and clears queue and inpatient clearance, all in one transaction under row locks. Settlement is now read from Paystack's settlement report for a single-transaction batch. Flutterwave and Monnify returns are not supported. |
| H3 key and factor management | **Resolved in code; operational condition before live** | Migration 150, `cloudMerchantCredentials.ts`, `cloudMerchantMfa.ts`, `cloud/merchant-maintenance.cjs`. Envelopes are v2 with a key ID; key rings come from mounted files (active key first, older keys decrypt-only); an offline owner tool re-wraps each hospital. TOTP seeds moved from the environment into `merchant_factors`, encrypted under a separate factor key that must differ from every credential key. The API can only read them. Provision, rotation and revocation are owner actions with an append-only history, and take effect without a redeploy. A revoked or rotated factor invalidates an in-flight confirmation. |
| H4 provider least privilege | **Resolved as a hard gate** | All four providers are fixed at `SANDBOX_ONLY`; every connect and checkout path rejects any other environment, and `liveEnabled` is false. Moniepoint now accepts only the `transaction:read` scope. This does not prove collection-only access. It keeps live use impossible until a provider can prove it. |
| L9 late payment after cancellation | **Resolved** | A closed CANCELLED order with a verified payment can be linked once to a matching manual POS or transfer payment, or refunded through the H1 dual-approval path. Both cannot happen for the same order. |
| L10 printed receipt names the printer | **Resolved** | Provider payments print "Online payment (provider)"; credits print "Credit Receipt" and "Payment reversed". |
| L11 missing pilot guards | **Resolved** | Migrations 146 and 148 now refuse to run outside the CI and pilot databases. |
| L13 limiter refuses new senders; IPv6 not grouped | **Resolved** | When full, the local table now evicts its oldest entry instead of refusing; IPv6 addresses are grouped by /64 and IPv4-mapped addresses are folded back to IPv4. The shared database limiter still applies. |

### Residual items from this recheck

**H1r (Medium). The old typed return and statement entries are still available.**
- File: `packages/emr-backend/src/controllers/cloudPilotFinance.ts` 96–115.
- The accountant's original `POST /:id` path still accepts REFUND, REVERSAL and STATEMENT entries typed by hand. These need no second approver, change no bill and show in the same finance history as verified returns and Paystack statements, which can mislead a reviewer.
- Fix: remove REFUND and REVERSAL from that path (or label them clearly as "unverified note, no effect"), and keep typed STATEMENT only for providers without a statement API, labelled the same way.

**H3 operational condition (before live).** Both key rings are still readable by the same API process, which needs them to work. That protects against a database-only or single-variable leak, but not against a compromised API host. Railway has no built-in secret-file mount or KMS, so before live write down where the key files come from, who can read them, how backups of retired keys are held, and test a full rotation on the pilot database. For the sandbox pilot, the environment-variable fallback for credentials is acceptable.

**Low items**
- L15. Returns and settlement checks cover Paystack only. A Flutterwave pilot payment can only be resolved manually or by cancellation. Either limit the pilot's cashier checkout to Paystack or accept this for the session.
- L16. Credit receipts also print "Online payment (provider)" as the signature line, although an administrator approved them. Show the approver for `PROVIDER_RETURN`.
- L17. Approving a return sets `hasUnclearedAddition=true` on the invoice, although nothing was added, so re-clearance may look like a new charge to staff. Consider a dedicated "payment reversed" flag.
- L18. No automated test for a partial refund (less than the gross), which should leave the invoice PARTIAL with the correct balance. Add one.

### Decision after this recheck

| Use | Recommendation |
|---|---|
| Isolated hospital-owned TEST account pilot | **Conditional GO.** All findings that applied to the pilot are resolved. Run only under the pilot conditions above, including the `X-Real-IP` edge check, preferably with Paystack only (L15), and with H1r fixed or the old typed entries left unused. |
| Live patient payments | **NO-GO.** By design: every provider is sandbox-only until collection-only access is proven (H4). M4 (platform-wide), H1r and the H3 operational condition also stand. |

## Recheck of H1r, L15, L16, L17, L18 — 27 December 2026, 12:25 WAT

Reviewer: Claude. Commit rechecked: `8d735e89`. All four CI jobs passed. Read-only.

| Finding | Status | Notes |
|---|---|---|
| H1r old typed entries still available | **Resolved** | `cloudPilotFinance.ts`: the typed REFUND, REVERSAL and STATEMENT endpoint now answers 410 for every request, so a stale tab cannot record an unverified entry; simulation history no longer appears in the finance view. Returns and statements go only through the dual-approved, Paystack-verified paths. |
| L15 returns are Paystack-only | **Resolved** | New cashier links are Paystack only in the API (`cloudCashierCheckout.ts`) and in the screen; a Flutterwave request is refused (tested). |
| L16 credit receipt names the provider | **Resolved** | Credit receipts print "Approved by" with the approving administrator. |
| L17 reversal sets the new-charge flag | **Resolved** | `hasUnclearedAddition` is no longer set; the cashier list shows a "Payment reversed" badge from the negative provider payment (the list already includes payments). Queue and inpatient clearance are still withdrawn. |
| L18 no partial-refund test | **Resolved** | Test confirms a ₦40 credit on a ₦123.45 bill leaves ₦83.45 paid, ₦40.00 due, PARTIAL, new-charge flag false and the credit visible. |

New Low item: L19. A credit receipt still shows "Status: SUCCESSFUL" in green in its header, like a payment. Consider "Status: REVERSED". The old `horama_pilot_finance` table and its simulation rows stay in the pilot database but are no longer shown or writable; drop the table when the pilot database is next rebuilt.

### Decision after this recheck

| Use | Recommendation |
|---|---|
| Isolated hospital-owned TEST account pilot | **GO under the pilot conditions above**: isolated pilot database, fictional data, Paystack only, the hospital enters its own TEST keys, owner supervises, and the `X-Real-IP` overwrite is confirmed at the pilot's public address before the session. No open finding blocks the pilot. |
| Live patient payments | **NO-GO** by design. Every provider stays sandbox-only until collection-only access is proven (H4); M4 (platform-wide) and the H3 key-handling plan also stand. |

## Review of the automatic Paystack TEST pilot — 28 December 2026, 15:20 WAT

Reviewer: Claude. Branch `codex/payment-pilot-infrastructure-20261226`, deployed commit `99e5aa4e` (with `4f486ed8`, tests and guide only, on top). Compared against the reviewed payment code at `8d735e89`. Read-only: no deployment, no Railway change, no credentials, no provider call.

Scope as requested: standard Test Secret Key handling, webhook signature verification, automatic invoice posting and duplicate-payment protection. The automatic mode is switched on by `CLOUD_AUTO_PILOT=on`, which `cloud/payment-pilot/runtime.cjs` sets only after asserting the pilot's Railway project, environment and service IDs, the restricted pilot login and the private pilot database.

### What was checked

| Area | Result |
|---|---|
| Test Secret Key handling | **Sound for TEST.** `cloudMerchantCredentials.ts` 107–108 and `cloudMerchantCheckout.ts` 68 accept only `sk_test_` keys in automatic mode, so live keys are refused. The connection is proven by reading one successful NGN test transaction back from Paystack (`domain` must be `test`), and every checkout re-proves the test domain. The key is stored only in the per-hospital encrypted envelope (key-ID rings from the pilot volume) and is never returned. Only Paystack can be connected. |
| Webhook signature | **Correct.** In automatic mode `cloudMerchantWebhook.ts` checks `X-Paystack-Signature`: an HMAC-SHA512 of the raw request bytes with the Test Secret Key, compared in constant time; the header must be exactly 128 hex characters. That matches Paystack's documented scheme. The payload is ignored until the signature passes. The secret is read from the hospital's own encrypted connection, located by the random endpoint ID, hospital code and provider; an encrypted marker records that the connection was set up in automatic mode. Verifying a connection registers a fresh endpoint ID tied to the signed-in hospital; the manual webhook-secret route is disabled. |
| Independent verification | **Unchanged and sound.** A signed notification is only a hint. The amount, currency, reference, transaction ID and test domain are fetched from Paystack before any receipt (reviewed code; the offline test covers wrong domain, currency, amount, reference and status). Anyone who learned the Test Secret Key could forge a signed notification, but still could not make an unpaid bill post, because Paystack's own record is checked. |
| Automatic invoice posting | **Unchanged reviewed path.** `postBoundTestInvoice` (H2 holds, M2 provider attribution, M3 resolution) runs only when `pilotScope` passes: posting flag on, pilot database, pilot login and pilot hospital. In automatic mode all manual cashier invoice payments are refused (`paymentsController.ts` 311), so an online payment cannot also be recorded by hand. The cashier screen shows the link and a QR code generated in the browser (no outside QR service) and refreshes the bill every 5 seconds. |
| Duplicate payments | **Sound.** One open order per invoice, one receipt per Paystack transaction per hospital, a payment linked to an order only once, Paystack's own refusal of a reused reference, the tenant-wide reference reservation, and now no manual recording at all in this mode. Replayed notifications return the existing receipt and do not post again. |

### Findings

**A1 (Medium). The deployed commit has no CI run.** No check runs exist for `99e5aa4e` or `4f486ed8`. Evidence is the offline `automatic-test.cjs` and 45 local tests. The new automatic-mode branches (endpoint registration in the verify route, secret selection by marker, the manual-payment block) are not covered by the database-backed webhook and posting tests. **Before entering a key,** run the existing `merchant-webhook-http` and `payment-security-http` suites against a disposable database with `CLOUD_AUTO_PILOT=on`, including one signed notification that posts a bill and one replay that does not.

**A2 (Medium, merge hazard). `Dockerfile.cloud-web` forces the pilot screens on.** Lines 20–21 declare the build argument as `off` but then set `ENV NEXT_PUBLIC_CLOUD_PAYMENT_PILOT=on` unconditionally, so any web build from this branch shows the pilot payment screens. Harmless on the isolated pilot. Fix it to `ENV NEXT_PUBLIC_CLOUD_PAYMENT_PILOT=$NEXT_PUBLIC_CLOUD_PAYMENT_PILOT` before anything from this branch reaches `saas-platform` or PR #92.

**A3 (Low). The automatic-mode switch is an environment flag only.** `sk_test_` acceptance and the new signature mode depend on `CLOUD_AUTO_PILOT` alone, without the database check that posting uses. The pilot runtime sets it safely. Before merging, tie it to `isolatedPilot` as well, so a mis-set variable elsewhere cannot start accepting full Test Secret Keys.

**A4 (Low). Notifications are refused while the supervised window is closed.** The window gate in `index.ts` 110–117 covers all of `/api`, including the webhook route mounted at line 125. Paystack will retry later, and pending orders are flagged after 15 minutes, so nothing is lost. But before closing a session, check that no test payment is still pending; and do not replace the Paystack connection while links are open, because that changes the endpoint URL and leaves earlier links to manual resolution.

**A5 (Note, not a pilot blocker). The Test Secret Key is full test-mode access.** In test mode it can also create test transfers and refunds. The app never calls those endpoints and no real money is involved. This is exactly why live stays NO-GO (H4): a standard live secret key would carry the same breadth with real money.

### Decision

| Use | Recommendation |
|---|---|
| Supervised automatic Paystack TEST pilot on the isolated pilot | **GO once A1 is done** (database-backed tests pass with automatic mode on). Keep the earlier conditions: fictional patients, the hospital's own dedicated Paystack TEST account, the key entered only by the hospital administrator in the EMR, owner opens and closes the window, and A4's checks at the end of the session. |
| Live patient payments | **NO-GO.** Unchanged (H4 sandbox-only gate, M4, H3 key-handling plan); A5 adds weight. |

## Recheck after Codex's 28 December changes — 28 December 2026, 21:20 WAT

Reviewer: Claude. Read-only. Commits reviewed: payment API `codex/emr-cloud-paystack-api` at `d8baeac3` (deployed as isolated pilot-api), Cloud staging web and API from `codex/cloud-admin-email-recovery` at `bf1b985a` (one-off staging deployments, based on `saas-platform` `bb988eb7` plus `codex/emr-cloud-paystack-test` and `codex/cloud-reset-dialog`). Not reviewed: `codex/payment-test-email-api` and `-web` (not deployed).

### Earlier findings

| Finding | Status |
|---|---|
| A1 no database-backed test of automatic mode | **Met locally.** `e60eddc1`: both HTTP suites passed with automatic mode on against disposable PostgreSQL 18 (signed delivery pays the bill, replay keeps one payment and receipt, manual block, cross-hospital rejection). No hosted CI run exists for any commit reviewed here (see B4). |
| A2 pilot screens forced on | **Resolved.** `Dockerfile.cloud-web` now passes the build argument through (default off). |
| A3 automatic mode was an environment flag only | **Resolved.** `0dd42e9f` also requires `isolatedPilot` for credentials, checkout, signatures, reconciliation and returns; it is included in the deployed payment API. |
| A4 window closure refused notifications | **Superseded.** The window has been removed (B1). |

### New findings

**B1 (Medium). The supervised window is gone; the pilot API is reachable all the time.**
- `packages/emr-backend/src/index.ts` (payment API branch) replaces the owner-opened window with an `Origin` check. That only stops other websites' pages; scripts and tools that send no `Origin` header still reach every route. Sign-in, staff passwords, administrator authenticator codes and the existing limits still protect everything, and only TEST money and fictional patients are involved. But the review's condition "owner opens and closes the window" no longer holds, and the API, login and webhook routes are exposed continuously.
- Acceptable for a TEST-only pilot if the owner accepts it. Mitigation: disconnect Paystack in the EMR and have the hospital rotate its Test Secret Key whenever testing stops for more than a day; keep the pilot hospital's staff accounts disabled when not testing.

**B2 (Medium). Password recovery for `pilot-admin` uses the authenticator alone.**
- `controllers/testAdminRecovery.ts`, `services/cloudMerchantMfa.ts` `consumeRecoveryPair`. Two consecutive fresh authenticator codes set a new password. The implementation is careful: fixed account and hospital, automatic-pilot scope, both codes must be the previous and current 30-second steps and newer than any code used before, shared 10-per-15-minutes limit, password and session revision change in one transaction, refresh tokens revoked, sockets disconnected, audit entry. But it turns two factors (password plus code for payment actions) into one: whoever holds the authenticator phone or its secret can take the account over and then approve payment actions.
- For the TEST pilot, acceptable if the owner accepts it. Before any wider use, replace it with the owner-mailbox link (Codex's undeployed `e7731f2f`) **plus** an authenticator code, or owner-led reset only.

**B3 (Medium, process). Shared Cloud staging runs unmerged, untested code.**
- Cloud staging API (`864772f6`) and web (`fb892672`) were deployed one-off from `bf1b985a`, which is not on `saas-platform`, has no pull request and no CI run. It changes sign-in for every staging hospital (First Specialist Hospital included): administrator email reset links, a session revision claim on every administrator token, and a database check on each administrator request. The next `saas-platform` deployment will silently remove all of it, including the Paystack TEST screens.
- The email-reset design itself is sound: registered address only, neutral reply before lookup, single-use 15-minute link carried in the URL fragment (never sent to the server or logs), digest bound to hospital, account, email and current password hash, one per minute and five per day, password change plus refresh-token revocation, socket disconnection and audit in one step. Older sessions stay valid until the first email reset, then stop.
- Fix: open a pull request into `saas-platform`, run the four CI jobs, review, merge and deploy normally. Until then, treat staging sign-in as changing without notice.

**B4 (Low). No hosted CI on any deployed commit.** `bf1b985a`, `9b831a5e`, `b0fb0adb` and `d8baeac3` have no check runs; evidence is local only.

### Decision

| Use | Recommendation |
|---|---|
| Paystack TEST pilot for the fictional `payment-pilot-a` hospital | **Conditional GO.** The payment core is unchanged from the reviewed version and A1–A3 are met. Conditions: the owner explicitly accepts B1 and B2 for a TEST-only fictional hospital; the hospital's own dedicated Paystack TEST account; the key entered only by the hospital administrator in the EMR; fictional patients; disconnect and rotate the Test Secret Key after testing. |
| Shared Cloud staging sign-in changes | **Merge through CI before relying on them** (B3). |
| Live patient payments | **NO-GO.** Unchanged (H4, M4, H3 key-handling plan); B1 and B2 would also have to be closed. |
