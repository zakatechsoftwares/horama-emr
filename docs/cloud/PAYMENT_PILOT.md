# Phase 6 — restricted fictional-hospital browser pilot
## 26 Dec 2026 — hospital-owned TEST account pilot

**Waiting for hospital accounts. Keep live payments disabled.** Use an isolated Cloud pilot with two fictional hospitals A and B and fictional patients only. The owner supervises. The hospital administrator operates the provider dashboard and enters credentials privately. No assistant enters passwords, keys or payment details. Disable screen recording, request logging and session capture. Keep credentials, callback URLs, card data and patient details out of evidence.

### Before the session

- Record the reviewed commit, four passing checks and pilot operator. Confirm the provider dashboard says TEST and identifies hospital A. Never use Zakatech's subscription account. Stop if the provider requires live activation or real money.
- For any staging migration, first take a backup and prove a private restore with matching hospital and finance counts and tenant isolation. Apply only the reviewed manifest after approval. Disarm the init job even on failure and verify it is off. Check the sandbox switches and independent encryption key provision privately.
- Use an active admin and proprietor, a cashier, a deactivated user and an administrator at B. Prepare an owner-controlled test mailbox if needed. Confirm no change in either hospital’s invoice, wallet, family or subscription totals throughout.

### Run once per online provider

1. The hospital connects its own test account. Refresh and sign in again. Confirm masked status only. Cashier, deactivated staff and B must have no access to A’s setup or history. Confirm cancellation leaves the connection unchanged.
2. Prepare three ₦123.45 sample invoices. Cancel the first checkout and leave the second pending. Neither should issue a receipt. On the third, the hospital completes the provider's hosted test flow privately. A redirect alone must never issue a receipt.
3. For Paystack and Flutterwave, configure A's test callback in the hospital dashboard. Require an authenticated notification and independent server verification of amount, NGN, reference and transaction. For Monnify use **Check provider status** only. Never accept an unsigned notification. Confirm the transaction appears only in A's test dashboard and produces exactly one TEST receipt. Retry after the cooldown and use provider redelivery where available. Expect the same receipt.
4. Repeat with sample wallet and family deposits. Compare receipt provenance and amount. Verify no clinical posting. On a collected sample invoice simulate settlement then a full refund. On another simulate reversal. Expect zero sample balance on collection and original balance after return. No second return, provider transfer or change to the original receipt is allowed. These are simulations. Separately compare provider-issued test settlement reports, fees and returns if available. Mark missing evidence blocked.
5. Rotate or disconnect with a pending checkout. Verify the previous endpoint and connection cannot complete it. In read-only grace, creation, recheck, simulation and callback writes must fail. Disconnect and revoke remain available. Suspension blocks administrator access. After restoration recheck pending items manually before starting another checkout.
6. For Moniepoint POS require a hospital-owned sandbox terminal and provider-approved simulator. Verify terminal-to-hospital ownership, approved, declined, timeout, duplicate and reversed outcomes against the provider log. Connection proof alone cannot pass this gate. Stop without a test terminal.

### Close and report

Revoke test endpoints, disconnect accounts, have the hospital rotate test credentials and restore disabled switches. Compare starting and ending totals. On any mismatch stop immediately and preserve only redacted evidence. Record date, commit, provider, fictional tenant label, case, expected and observed result, pass/fail/blocked and reviewer. Require independent review before any release. This pilot cannot authorize live payments.

19 Dec 2026 — ChatGPT, PR #92; Claude handed back this branch at 437d671.

Owner confirmed that dedicated hospital-owned provider test accounts are not yet available and asked us to continue with fictional-hospital browser tests. No live credentials or funds, no real patient or email data, no Railway deployment, no shared staging mutation, no new paid cloud services. Keep draft PR #92 unmerged; provider account permissions, independent security and release gates remain.

## Browser rehearsal
New cloud/tests/payment-browser.cjs runs on the existing disposable CI PostgreSQL database with the restricted role, real tenant middleware, real sign-in and billing/payment/wallet controllers and the Cloud Next.js interface in Chromium. Hospital discovery/branding and notification presentation are fixture endpoints; subscription access is disabled only for the disposable harness. Both hospital IDs are fictional CI fixtures, and all browser network requests outside loopback are blocked. Provider sandbox flags are off. The test asserts actual wallet cash/POS/transfer postings with reference validation, duplicate rejection and persisted balances, invoice overpayment refusal and partial POS collection, accountant read-only invoice view, and no legacy gateway requests. No actual bank payment or email is sent. All new checks are pending until CI has completed.

## Remaining
Actual Resend delivery on an isolated deployment to an owner-approved test mailbox; realistic signed-in admin/provider self-service and provider-specific test credentials entered by the hospital directly, actual checkout/webhooks (Monnify independent verification only), Moniepoint sandbox terminal, clinical/HMO/settlement/reversals, independent review, and production authorization. Never use Zakatech subscription account or Enterprise credentials. Preserve overpayment guard: use separate wallet/family funding for advances, distinct receipt/reference; never record a single external receipt twice or automatically allocate a single transfer across ledgers without an atomic split workflow.

## First browser run and focused correction
Run 50468117775: empty bootstrap, web typecheck and backend access jobs passed; isolation reached the NEW browser step after the database/payment HTTP checks. The initial browser rushed the SSR sign-in form before hospital lookup/hydration and got a native form navigation; an unscoped Prisma disconnect masked the original timeout. Revised test waits for the hydrated hospital heading and scopes fixture pool disconnects. Cloud sign-in now disables submission while hospital identity is checking (Enterprise unchanged). Cloud invoice forms explain the single-receipt wallet-funding route for advances and omit misleading external reference fields for internal wallet/family deductions. Revised test exercises wallet-funded invoice deductions. Retest required; do not claim pass yet.

## Second run and actual sign-in defect
Run 50468736173 attempt 2 passed backend access, Cloud web check and empty Cloud bootstrap; isolation passed the signed webhook, external finance and cross-ledger collection steps before failing actual staff login with 500. Prisma 5 cannot deserialize the void result of migration 128's durable login-success function; the failure function has the same defect. Cast both SQL results to text in the Cloud-only throttle wrapper (no SQL or permission change, no bypass). The browser pilot now asserts a wrong password yields 401, the sixth failed attempt for the same typed identifier in the second fictional tenant yields 429 with Retry-After, and actual sign-in in the first tenant still succeeds. Retest pending. This defect may affect the baseline Cloud staging branch with migration 128; no staging change was made. Coordinate a separate reviewed auth-only fix with Claude before any deployment. Enterprise login does not invoke these functions.

### Authenticator checks before connecting an account

Follow the private enrollment procedure in PAYMENT_SECURITY_REVIEW.md. Confirm an absent, reused or another user's factor cannot change provider settings. Use the next code for each new confirmation. Exercise revocation and owner-assisted recovery. Stop if any replica accepts a revoked enrollment.

## 26 Dec — isolated cashier checkout

Only a private fictional installation may use this path. The shared staging manifest deliberately excludes migration 141. Prepare an empty Cloud test database named `zakatech_cloud_payment_pilot` and restricted login `zak_pilot_horama` with the existing tenant API role. Install the reviewed Cloud prerequisites through 140 and then 141. Never copy hospital records into this database. Keep all existing backup and restore requirements for staging. No deployment is authorized by this checklist.

Build the Cloud web app with NEXT_PUBLIC_CLOUD_PAYMENT_PILOT=on. Configure the API for one fictional hospital UUID in CLOUD_PAYMENT_PILOT_HOSPITAL with CLOUD_TEST_INVOICE_POSTING=on and the existing test checkout and signed webhook prerequisites. Keep CLOUD_DISPOSABLE_CI unset. Confirm the administrator can see the connected test account and that notifications are configured. Use Paystack or Flutterwave. Monnify requires independent manual verification and POS needs a terminal.

1. As an active cashier open an issued fictional out-of-pocket invoice without an encounter. Both hospital number and invoice number must begin with CI-. Use ₦123.45. Choose **Create test link**. Reopening the same request should return the same link. Another cashier must not retrieve it.
2. The hospital completes hosted TEST checkout privately. Refresh the bill after the signed callback. Expect a single PAYMENT_LINK receipt, zero outstanding and queue clearance. Redeliver once and check the same totals. Administrator payment history shows posting separately from verification.
3. On a separate sample change the balance before notification. Expect no payment or clearance and a review hold even on redelivery. Do not collect again. Preserve redacted evidence and investigate against the original provider account. Disable the pilot switches after testing.

No HMO, deferred balance, partial link, encounter-linked order or live collection is enabled. Review holds have no automatic release. Account setup, delivery and real hospital TEST evidence remain outstanding.

## Accountant reconciliation rehearsal

Install 142 after 141 only in the empty isolated fictional pilot. Keep both out of shared staging. Use an active accountant from the same hospital. Open **Payments → Test reconciliation**. The summary covers the latest 100 pilot orders subject to the selected filters. Ordinary cash, wallet and subscription transactions are excluded.

1. Locate a posted sample by invoice, transaction or receipt. Verify the provider and hospital account in its TEST dashboard. A pending or held checkout cannot be settled here.
2. Enter the numeric transaction ID and the NGN statement amounts. Obtain the expected fee independently from the test fee schedule. Enter zero for no returns. The app checks gross less cumulative returns less fees against net, including negative net for a retained fee. Use a one-kobo mismatch first. Expect Review, then save the correct statement. Both entries must remain visible.
3. Simulate a partial refund with a reason. Expect Awaiting statement and a reduced maximum return. Check that a stale second tab cannot submit against the previous revision. Enter a new statement including the cumulative return and adjusted net. The previous match must remain in history.
4. On a separate receipt simulate a full reversal. Check that a second return is blocked. Confirm unchanged patient bills and clinical clearance. Verify a cashier and another hospital cannot update the order.

This is manual comparison. The operator verifies account ownership and the fee schedule. Match does not prove bank settlement. Returns are append-only simulations with no payout instruction, patient credit, bank integration or authority to refund real money.

## Payment monitoring and recovery

Apply 143 with the normal reviewed Cloud migrations before enrollment. Migration 144 depends on 141 and belongs only in the isolated fictional pilot or disposable CI. Keep all pilot-only migrations out of shared staging.

1. The owner verifies identity and provisions a distinct authenticator privately as described in PAYMENT_SECURITY_REVIEW.md. In Payment integrations the administrator selects **Activate authenticator** with their own password and current code. Confirm activation and wait for the next code. Repeat for each hospital. Never send setup material or codes to support.
2. Leave a fictional checkout pending for 15 minutes. Confirm the attention filter flags it. The screen refreshes the latest 100 orders every minute while open. For an unbound sample use Check provider status. For a cashier order ask for signed redelivery from the original provider dashboard. Do not start another payment.
3. In disposable CI interrupt posting after committing a verified notification. The order should become eligible for **Retry local posting**. Confirm with password and a new code. Expect a single posted receipt and no new provider call. Check the bill, payment history and queue. Repeated clicks cannot create a second credit.
4. Check another hospital has no access. A changed bill stays on hold. If the provider connection changed, the cashier is inactive or a queue update fails, investigate before another attempt. Do not manually credit a test receipt. Recovery records the actor and time. Allow one minute before retrying.

There is no background alert sender or automatic approval of disputes. The dashboard does not cover older orders outside the latest 100.

### Pause and resume check

Include migration 145 in the isolated pilot after 144. Pause automatic posting while leaving sandbox notifications enabled. Confirm the cashier checkout stays bound, its URL remains hidden from administrators, and manual verification and sample return actions remain unavailable. After a signed test notification restore posting and recover once. Require a single posted payment and no new provider request. Record the exact commit and independent review decision before the hospital session.
