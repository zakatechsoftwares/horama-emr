# Zakatech EMR Cloud — payment security review (Phase 5)

19 December 2026 • ChatGPT • Owner-approved development, code isolated on `codex/cloud-merchant-payments-20261217` (draft PR #92). Claude owns PR #99/migration 128; no updates to that branch. This is a scoped engineering review and remediation, **not** a penetration test, PCI certification, provider attestation, or authorization to collect real money.

## Release decision: NO GO for live payment gateways

No hospital-owned live or sandbox credential was used by this review, no real payment/refund/payout or deployment was made, and no patient ledger was changed in a running application. The hospital-provider connection and hosted checkout are sandbox-only. The platform subscription merchant and patient collection merchants are separate. Do not reuse Zakatech subscription credentials for hospitals. Enterprise clients remain untouched.

| Finding | Risk | Disposition / remaining evidence |
|---|---|---|
| Card data and payout access | Critical | Hosted provider checkout only, no card number/CVV collected. No integrated live payout/refund routes on Cloud; legacy shared wallet/transfer/merchant routes blocked. Live credentials prohibited until independently proven collection-only and approved per provider. |
| Overlapping hospital credentials, data and roles | Critical | Per-hospital RLS and authenticated tenant context; AES-256-GCM hospital/provider/purpose-bound ciphertext; connection reads do not expose secrets. Active administrator/proprietor reconfirmation and active cashier DB checks. Rechecked merchant roles in write transactions; key rotation/connection version invalidates old endpoint. Real provider account ownership and scope evidence still needed. |
| Reusable/manual collection references | High | Migration 131 adds tenant-wide unique append-only reference reservations (normalized ASCII, across invoice, family, wallet deposits and cash refund attestations). A reservation and posting share a DB transaction; historical references checked before recording, no rewrite/backfill of old references. Cash is an attestation not provider verification; a new cashier cash receipt can still be fabricated, and historical duplicates require finance review. Distinct hospitals may reuse the same reference safely. |
| Amount manipulation and concurrent payment/withdrawal recording | High | Cloud exact positive two-decimal amounts; explicit methods; invoice row serialized, payment, paid amount/balance, wallet debit and deferred-credit effects commit together. Reject already paid/waived invoices and payments above confirmed balance; HMO pending coverage not collectible as patient liability. Wallet refunds are cash **already handed back** with a unique receipt and conditional nonnegative balance update. Queue and notification work follows the core commit; pharmacy/HMO/ward/browser workflows and other internal finance paths require regression testing. |
| Reconfirmation brute-force across replicas | High | Per administrator database counter (max 10 validly formed confirmations/15 minutes, including successful requests; no reset on success). Password not stored in counter. Claude's separate general login throttle migration 128 remains pending. MFA/authorized device or stronger step-up and key rotation procedures still required for live keys. |
| Webhook authenticity and replay | High | Existing raw-body signatures/shared-secret comparisons plus independently queried provider results, exact reference/amount/currency/transaction ID, current connection generation, receipt uniqueness and rate limits. Signed fictional provider rehearsal passed on previous code. Monnify official docs state its sandbox notifications do not carry monnify-signature: provisioning and URL display disabled for Monnify sandbox, manual independent verification remains; signed mock test is not evidence of a real sandbox callback. |
| Notification tenant routing | High | Role-recipient cache now includes hospital; existing WebSocket tenant check retained. Clinical report clearance on Cloud restricted to that paid bill rather than other reports for same patient. |
| Receipt numbers and cash retry | Medium | Cloud uses globally unique REC-CLOUD UUID receipts instead of process-local sequential generation. External references reject replay; cash without an independently supplied reference receives server-generated unique reference, so retries with new cash reference may still require cashier review. Before final launch add end-to-end client request-id retry semantics, refunds/reversals and daily settlement/reconciliation. No accounting certification. |

## Provider-specific go/no-go

- **Paystack:** test-domain proof using restricted key, separate webhook secret. Provider documentation supports transaction read/write and separate transfers/refunds permissions; a usable restricted prefix does not prove scopes and scopes may be modified later. Require collection-only grant proof, independently validate/test revocation and settlement ownership, no transfers/refunds permission, MFA before any live setup.
- **Flutterwave:** sandbox-only; official authentication documentation describes full-access secret keys. Do not request a subscriber's live full-access secret; find provider-confirmed scoped/merchant-authorized collection-only channel or retain manual bank/POS.
- **Monnify:** sandbox fixed origin, sandbox key/contract and independent verification; actual contract-to-merchant association, collection-only live authorization and settlement ownership unverified. Sandbox webhooks unsigned: use Check payment; do not bypass signature validation.
- **Moniepoint POS:** read-only sandbox introspection validates scope, business and environment. Terminal ownership, amount units and real terminal transaction verification still unproved; no push to terminals or real integration.

Provider sources checked 19 Dec 2026: https://paystack.com/docs/developer-tools/api-keys/ ; https://support.paystack.com/en/articles/11633026 ; https://developer.flutterwave.com/docs/authentication ; https://developer.flutterwave.com/docs/transaction-verification ; https://developers.monnify.com/docs/webhooks ; https://developers.monnify.com/docs/collections/manage-payments/verify-transactions ; https://docs.pos.moniepoint.com/ .

## Evidence and gates

- Prior remote run #50459610369: access/backend build, frontend typecheck, empty bootstrap, restricted migration 130 and signed fictional notification HTTP test (three providers/two hospitals; clinical balances unchanged) passed. New outgoing finance HTTP test stopped before assertions due missing shared build. Next run #50459902398 passed backend/web/empty bootstrap but isolation stopped at unrelated existing hospital-portal.cjs segmentation fault (139), before new finance test. No test suppression or weakening.
- Review increment: local 37/37 dependency-free unit tests, Node script syntax and TS/TSX syntactic transpilation. Migration 131 restricted SQL and focused real JWT/Prisma/PostgreSQL HTTP tests added to CI: inactive/cross-hospital user, malformed amount, historical/normalized replay, concurrent different ledgers and invoice overpayment, rollback, cash refund race, durable merchant lock. These tests use disposable DB and fictional fixtures only.
- **Still blocking production:** all CI gates on latest head, actual hospital-owned sandbox checkout and provider callbacks (Monnify independent query only), independent security review including alternative internal finance routes and legacy Cloud APIs, real email and signed-in browser tests, clinician queue/HMO/partial and overpayment/regression tests, automated live reconciliation/ledger posting with provider receipt provenance and settlement/reversal workflow, external webhook resilience/rate limiting, key management/rotation, provider-enforced least privilege and stronger step-up. Never reuse an unverifiable test collection as a real patient receipt. No live flag enabled.

## 26 Dec 2026 — branch review after subscription changes

The setup router requires authenticated ADMIN or PROPRIETOR and checks current active membership. Connection changes, checkout creation and simulations require password confirmation under a durable attempt limit. History and manual recheck rely on the active privileged session. No independent second factor was found on these routes. Require separate enrollment, recovery, revocation and recent MFA evidence for sensitive operations before live use. Independent review is outstanding.

The raw notification route precedes staff middleware. Its former socket permission allowed reads during grace. Require FULL before sandbox reconciliation when subscription enforcement is enabled. Retain read-only access to history and the narrow disconnect and revoke exceptions. Recheck pending receipts after renewal. A public webhook must never act as a cashier.

Migration 139 retains full-value simulation events per tenant and receipt with actor and time. Returns are mutually exclusive. No settlement feed, fees, partial refund, bank instruction, clinical allocation or actual POS transaction is implemented by these events. A sample amount lacks patient identity, invoice binding and patient liability. Never infer those from provider text or convert a TEST receipt to clinical credit.

## 26 Dec — merchant authenticator pilot

Migration 140 adds a durable high-water mark for each hospital and administrator. Password-confirmed merchant actions also require the current six-digit authenticator code. The quota covers failed codes and a consumed code remains spent even if the provider fails. Wait for the next 30-second interval before retrying.

H3, migration 150. Mount independent secret-manager JSON arrays of random 32-byte hex keys via CLOUD_MERCHANT_KEY_FILE and CLOUD_FACTOR_KEY_FILE. First key writes. Other keys decrypt only. The old credential variable is a sandbox compatibility fallback. To migrate v1 set CLOUD_MERCHANT_LEGACY_ID to the first 24 lowercase hex characters of SHA256 of the old binary key. Pause writes, load both generations on every replica, rotate each hospital, verify all v2 IDs and successful reads, remove retired keys and the legacy ID everywhere before resuming. Retain separately controlled backup recovery material.

Use the offline owner utility with Node 24 and pg installed, protected PostgreSQL settings for an individually identified maintenance operator with RLS bypass and necessary table rights. Run node cloud/merchant-maintenance.cjs ACTION HOSPITAL_UUID ACTOR_ID. For rotate use all as actor. For provision, independently verify identity and pipe a fresh 160-bit uppercase Base32 seed directly from secure provisioning over stdin, privately pairing the authenticator. No terminal input, logs or arguments for seeds. User activates with password and current code. For loss or departure disable access and run revoke before any replacement. Review merchant_factor_history for operator, actor and event. Existing environment enrollments must be replaced. No password-only recovery.

The backend now handles verified test callbacks directly in disposable CI. Both CI switches, the disposable database and login, a tenant-bound fixture order, active cashier and matching fictional out-of-pocket bill are required. PAYMENT_LINK replaces the earlier transfer stand-in. The payment and binding commit together. Visit advancement follows and can retry on redelivery. No production order creator or live provider path exists.

## Enrollment activation and local recovery

Migration 143 requires activation even for previously provisioned accounts. The owner privately supplies the unique random factor through secret management. The application stores a hospital and actor bound fingerprint and activation time. The enrollment endpoint never returns a seed. Activation requires active administrator or proprietor membership, password confirmation and a fresh code. The same counter and quota protect enrollment and subsequent sensitive writes. Changing the seed invalidates activation. Remove old material from all replicas and never recycle a retired seed. There is no self-service password-only reset.

Migration 144 logs authorized recovery attempts and coordinates queue retries. Recovery uses the original signed, independently verified test receipt and current connection inside the isolated pilot. It never initiates a checkout or converts a manual result into a webhook receipt. Keep provider evidence, release approval and independent security review open.

## 26 Dec — author review before independent assessment

**NO GO.** The draft had treated pilot bindings as absent when posting was disabled. A paused worker could leave a cashier order eligible for manual verification and sample return simulation. Manual provenance cannot support the required webhook posting. The admin API now discovers bindings independently of worker state. Migration 145 adds restrictive insert policies in isolated installs after 141–144. Tests cover paused administrator checks, database rejection of manual receipts and sample returns, and subsequent signed recovery.

Independent reviewer checklist for the exact candidate commit

- Verify two-hospital isolation with restricted database roles, including paused posting and disabled subscription access. Confirm cashier links never appear in administrator history and holds survive replay.
- Verify factor provisioning and removal on every replica, rotation during verification, recovery identity checks, credential redaction and provider-enforced permissions. Confirm the raw notification ingress has appropriate rate limits before exposing it publicly.
- Check duplicate provider redelivery and recovery after worker interruption against payment counts, queue transitions and audit records. Review cashier, administrator and accountant permissions separately.
- Verify migration ordering in a private fictional database. Shared staging excludes 141, 142, 144 and 145. Confirm no route from the pilot to Enterprise or subscription credentials.
- Record reviewer, commit, date, redacted evidence, findings and decision. Passing automated tests alone cannot authorize a pilot or live collection.

## M1a — Railway client isolation

For the merchant notification route only, Railway deployments use the single edge-overwritten X-Real-IP value for both local and shared IP limits. X-Forwarded-For is ignored. Missing, chained or invalid edge values share a conservative unknown budget. Direct installations use the socket peer. No app-wide proxy trust setting changes. Keep the API behind the Railway edge and restrict direct internal access. Before a hospital session verify the edge still overwrites the header and that valid notifications reach the API from distinct sources. The per-endpoint limit remains shared across senders.

## H1 and L9 — verified test returns

Migration 151 is for isolated installs only. An active accountant selects a signed Paystack posting in pilot finance and submits the processed refund ID and amount. Reversal means the entire original amount. A different active administrator or proprietor uses password and fresh MFA in Merchant Connections. Approval reads Paystack's test proof and refund endpoint under the original connection. It requires an exact processed NGN match. No refund is initiated. An order lock, cumulative cap and unique evidence prevent double credits. A negative PAYMENT_LINK row and credit receipt preserve the original, reopen the standalone invoice and remove financial clearance in one transaction. Existing clinical encounters are excluded. Late verified cancelled orders accept a full credit without changing a bill.

Manual statements and simulation rows remain exercises only. Provider statement reconciliation, other provider adapters, real TEST responses and clinical workflow validation are required before live use. Do not infer that a simulated match proves settlement.

## H4 — provider scope decisions

All four are SANDBOX_ONLY. No configuration enables live use. Require independent provider confirmation, account-specific machine-verifiable scope checks at connection and before use, periodic revalidation, and automatic suspension on uncertainty or scope change before reconsidering.

| Provider | Evidence gap |
| --- | --- |
| Paystack | Restricted prefix and test transaction establish the test domain. Dashboard permissions can change. |
| Flutterwave | Test prefix only. A general secret may authorize transfers. |
| Monnify | Sandbox host only. The API pair may authorize disbursements. |
| Moniepoint POS | Introspection must return a single sandbox business with transaction read access only. Terminal operations are disabled. Ongoing proof is unavailable. |

H1 settlement follow-up. Pilot finance can now check an original Paystack test settlement ID against the provider settlement list and its transaction report. Only an exact successful single-transaction NGN batch in the latest 100 reports, with matching reference, ID, gross, fees and net, can produce “Provider verified”. Returns pending or already approved prevent a new original settlement match. The report survives subsequent returns as historical evidence. Typed comparisons have no authority. Multi-item batches, adjustments, returned funds and provider response shapes still require independent validation.
