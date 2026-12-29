# Payment pilot — pilot-day checklist

**Waiting for owner approval.** Do not provision the environment or create Railway services until the owner approves. The [independent review at 8d735e89](https://github.com/zakatechsoftwares/horama-emr/blob/main/docs/cloud/PAYMENT_INDEPENDENT_REVIEW.md) covers a supervised, isolated Paystack TEST session only. Live payments remain **NO-GO**.

The owner supervises every step. Use fictional patients only. Disable recording and request capture. Never share or record passwords, keys, authenticator codes or card details. Stop on any failed check, unexpected balance or request for real money.

- [ ] **1. Owner and platform operator — isolate the database.** After approval, confirm the reviewed build and four passing checks. Follow the [isolated installer](https://github.com/zakatechsoftwares/horama-emr/blob/595a2d03/cloud/payment-pilot/README.md) for a fresh private pilot database. Disarm the init job even on failure. Verify fictional hospitals A and B cannot see each other’s records. Record starting totals and enable checkout only for A. Keep staging and Enterprise untouched.
- [ ] **2. Platform operator — verify the public address before the session.** Send a harmless request with a deliberately false `X-Real-IP` to the pilot’s actual public address. Privately confirm the API receives the known sender address in its place. Record only pass or fail. Stop if overwrite is unconfirmed.
- [ ] **3. Owner and each hospital administrator — enrol privately.** Verify each identity separately. Follow [private factor provisioning](PAYMENT_SECURITY_REVIEW.md) with a unique authenticator per user. Each administrator activates privately with their own password and fresh code. Verify the enrolment audit and rejection of a reused code.
- [ ] **4. Hospital administrator — connect Paystack.** Confirm hospital A’s own dashboard is in TEST mode. Privately enter its restricted TEST key, test reference and webhook details in Merchant Connections. Verify the signed callback configuration and masked connection status. Never use Zakatech’s subscription account.
- [ ] **5. Cashier and hospital tester — test checkout.** Create three fictional ₦123.45 invoices. Cancel one checkout, leave one pending and complete the third privately on Paystack TEST. Only the completed payment should post. Confirm a signed callback, one SUCCESSFUL receipt, zero due and no duplicate on redelivery. Check hospital B remains unchanged.
- [ ] **6. Hospital operator, accountant and separate administrator — test a partial refund.** The hospital operator processes ₦40 in Paystack TEST. The accountant submits its processed refund ID. A different administrator approves with fresh MFA. Verify one credit naming the approver with **Status: REVERSED**, ₦83.45 paid, ₦40 due, PARTIAL status and clearance withdrawn. Confirm no new charge or duplicate credit.
- [ ] **7. Hospital administrator and platform operator — close down.** Reconcile balances, close outstanding test links and revoke the callback. Disconnect in the EMR. The hospital rotates its Paystack TEST keys and webhook secret. Verify the old connection cannot post. Disable pilot switches and revoke temporary access. The owner records the commit, reviewers and redacted outcomes only.

## Background and rehearsal notes

Earlier scenarios below are reference material. Follow the checklist above for the approved scope.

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

Build the Cloud web app with NEXT_PUBLIC_CLOUD_PAYMENT_PILOT=on. Configure the API for one fictional hospital UUID in CLOUD_PAYMENT_PILOT_HOSPITAL with CLOUD_TEST_INVOICE_POSTING=on and the existing test checkout and signed webhook prerequisites. Keep CLOUD_DISPOSABLE_CI unset. Confirm the administrator can see the connected test account and that notifications are configured. Cashier checkout accepts Paystack only. Monnify requires independent manual verification and POS needs a terminal.

1. As an active cashier open an issued fictional out-of-pocket invoice without an encounter. Both hospital number and invoice number must begin with CI-. Use ₦123.45. Choose **Create test link**. Reopening the same request should return the same link. Another cashier must not retrieve it.
2. The hospital completes hosted TEST checkout privately. Refresh the bill after the signed callback. Expect a single PAYMENT_LINK receipt, zero outstanding and queue clearance. Redeliver once and check the same totals. Administrator payment history shows posting separately from verification.
3. On a separate sample change the balance before notification. Expect no payment or clearance and a review hold even on redelivery. Do not collect again. Preserve redacted evidence and investigate against the original provider account. Disable the pilot switches after testing.

No HMO, deferred balance, partial link, encounter-linked order or live collection is enabled. Review holds have no automatic release. Account setup, delivery and real hospital TEST evidence remain outstanding.

## Accountant reconciliation rehearsal

Include pilot migration 151 after 149 only in the empty isolated fictional pilot. Keep both out of shared staging. Use an active accountant from the same hospital. Open **Payments → Test reconciliation**. The summary covers the latest 100 pilot orders subject to the selected filters. Ordinary cash, wallet and subscription transactions are excluded.

1. Locate a posted sample by invoice, transaction or receipt. Verify the provider and hospital account in its TEST dashboard. A pending or held checkout cannot be settled here.
2. Provide only the Paystack settlement ID. Confirm an exact single-payment report shows Provider verified. Unsupported or mismatched reports must stay unconfirmed. Old typed accountant actions must return HTTP 410 and never appear in verified totals.
3. For an already processed TEST refund of ₦40 against ₦123.45, the accountant requests a credit using the refund ID. A different administrator checks the details and approves with fresh MFA. Confirm ₦83.45 paid, ₦40 due, PARTIAL status and clearance withdrawn. Expect Payment reversed without a new charge. Print the credit as a third user and check the approving administrator's name.
4. On a separate bill test a full reversal. Confirm a duplicate or excess credit fails. Verify another hospital cannot request or approve it. No provider payout is initiated here.

## Payment monitoring and recovery

Apply 143 with the normal reviewed Cloud migrations before enrollment. Migration 144 depends on 141 and belongs only in the isolated fictional pilot or disposable CI. Keep all pilot-only migrations out of shared staging.

1. The owner verifies identity and provisions a distinct authenticator privately as described in PAYMENT_SECURITY_REVIEW.md. In Payment integrations the administrator selects **Activate authenticator** with their own password and current code. Confirm activation and wait for the next code. Repeat for each hospital. Never send setup material or codes to support.
2. Leave a fictional checkout pending for 15 minutes. Confirm the attention filter flags it. The screen refreshes the latest 100 orders every minute while open. For an unbound sample use Check provider status. For a cashier order ask for signed redelivery from the original provider dashboard. Do not start another payment.
3. In disposable CI interrupt posting after committing a verified notification. The order should become eligible for **Retry local posting**. Confirm with password and a new code. Expect a single posted receipt and no new provider call. Check the bill, payment history and queue. Repeated clicks cannot create a second credit.
4. Check another hospital has no access. A changed bill stays on hold. If the provider connection changed, the cashier is inactive or a queue update fails, investigate before another attempt. Do not manually credit a test receipt. Recovery records the actor and time. Allow one minute before retrying.

There is no background alert sender or automatic approval of disputes. The dashboard does not cover older orders outside the latest 100.

### Pause and resume check

Include migration 145 in the isolated pilot after 144. Pause automatic posting while leaving sandbox notifications enabled. Confirm the cashier checkout stays bound, its URL remains hidden from administrators, and manual verification and sample return actions remain unavailable. After a signed test notification restore posting and recover once. Require a single posted payment and no new provider request. Record the exact commit and independent review decision before the hospital session.
