# Independent review of Claude’s work, 28 December 2026 – 1 January 2027

**20 findings · 6 High · 10 Medium · 4 Low**

**Hold #235 for production. Keep payments TEST-only.** The most urgent accounting defect is in Sample. A successful provider payment can disappear from the bill and wallet while the cashier sees “paid”. That code is absent from #235.

| Snapshot | Scope |
|---|---|
| main `1346232d` | `docs/cloud/HANDOVER.md`, especially lines 7–55. #227 is a handover update. |
| saas-platform `5e4d8531` | #223, #225, #226, #228, #230, #234 |
| sample `a376c3bb` | #232, #233, #236–#240 |
| #235 `13fe0b9f` | Open against client-horama `14caa72b`. Nine files, six added server lines, no payment or schema changes. |

Static review of these revisions and public Paystack documentation. I did not run application code, migrations, provider calls or deployments. The handover reports successful Sample checkout, webhook and cancellation, no assigned terminal and no automated Sample payment tests. These observations do not exercise failure recovery. Railway deletion, backups and service settings are reported history, not independently inspected.

Line numbers refer to the snapshots above. **B** denotes `packages/emr-backend/src`, **W** denotes `packages/emr-web/src`, **P** denotes Sample `B/controllers/paystackController.ts`. All examples use fictional accounts and amounts. High indicates possible lost or incorrect financial records or major control failure. Medium indicates a release, privacy or operational risk. Low indicates misleading feedback or avoidable friction.

## Sample demo

### S1 · High · A provider success can permanently lose its posting

**P:85–89,109–129,147–152,246–250**, **B/services/providerInvoicePayment.ts:10–36,50–64**. The conditional update commits PAID first. The shared helper creates a payment, credits the invoice and advances downstream work in separate operations. Only the wallet increment and its DEPOSIT share their own transaction.

For a ₦7,000 payment against ₦5,000 due, a receipt insert failure leaves no bill credit. A later wallet failure leaves ₦2,000 missing. The first webhook can return 500, but the retry sees PAID and exits before repairing anything. A competing update that wins the claim also makes the loser report PAID regardless of actual state.

**Fix first.** Verify externally, then in one database transaction lock the order and invoice, reread state, allocate integer kobo, post the receipt, bill and wallet entries and mark PAID last. Pass one transaction client through all financial helpers. Enforce unique provider/reference and leg identifiers. Queue notifications and clinical follow-up durably for idempotent processing after commit. Alternatively retain VERIFIED until a retryable posting worker succeeds. Reconcile existing PAID references against both legs before replaying anything. Do not rerun a partially posted receipt blindly.

### S2 · High · Cashier and provider can spend the same balance

**P:109–123,221–236**, **B/controllers/paymentsController.ts:208–211,348–372**, **B/services/invoiceService.ts:17–28**. The cashier checks PENDING outside the financial writes. Once S1 marks PAID, that guard is gone. Suppose settlement reads ₦5,000 due, another cashier pays ₦2,000, then the provider applies ₦7,000 using its earlier split. ₦5,000 instead of ₦3,000 goes to the bill and only ₦2,000 instead of ₦4,000 reaches the wallet. Separate increment and balance updates can also leave a stale balance.

Serialize every collection path on the same invoice lock, including opening a link. Recheck pending orders, invoice eligibility and the current patient under that lock. Derive the split there. Test each order of arrival and assert that the two provider legs sum to the verified amount exactly once.

### S3 · High · Local cancellation can hide a later successful charge

**P:88,102–106,142–149,255–266,326–334**. A hosted link is cancelled locally after one pending check. A terminal push timeout is treated as non-delivery and archive errors are ignored. A fictional patient can complete checkout while the cashier cancels and takes cash. A later success event then hits the early return for a closed row. Cancellation also ignores the conditional update count and can report cancellation after settlement won.

Keep an uncertain request in review, confirm closure with the provider where possible and reread the winning state. Reconcile late success even on cancelled or failed rows. Flag duplicate collections for review before releasing another payment route.

### S4 · High · Terminal verification uses the wrong documented identifier

**P:91–107,141–149,316–333**, **packages/emr-backend/prisma/migrations/20261231200000_paystack_terminal/migration.sql:2–6**. The terminal push uses numeric ID and offline reference, as documented. Verification instead requires the payment request **code**. The schema stores the numeric request ID and a synthetic reference derived from the offline reference. A paid terminal request can therefore remain pending. The verifier also manufactures the expected reference and test domain, defaults missing currency to NGN and accepts several alternative success indicators. A partial or ambiguous response should not clear a bill.

Persist request code, ID and offline reference separately. Verify by code and require matching identity, test domain, NGN, amount and definitive paid evidence. Paystack’s example shows an unpaid object with `paid: false` and pending status. It does not establish all accepted success variants. Both webhook names are documented. The request event assumes a numeric data ID. A charge event with a separate transaction reference will miss the synthetic reference and receive 200. Retain unmatched events for reconciliation. Verify both payload contracts with redacted fixtures. Keep terminal selection disabled until Paystack confirms TEST support and an assigned device completes a supervised test. No conclusion that TEST terminals are supported or unsupported.

Sources include [Payment Requests, including Verify and Archive](https://paystack.com/docs/api/payment-request/), [Terminal events](https://paystack.com/docs/api/terminal/), [Webhook events and retries](https://paystack.com/docs/payments/webhooks/).

### S5 · Medium · Replacing the merchant can strand outstanding links

**P:89,133–139,177–195,273–289**, **W/components/settings/PaystackTestSettings.tsx:60–82**. Replace merchant A with B while A has a pending link. Verification and signature checking now use B’s key. The upsert also leaves A’s terminal selected. Disconnect removes the only key. Block replacement or disconnect until pending items reconcile, or retain a versioned verification binding for open orders. Clear and revalidate the terminal on account changes.

### S6 · Medium · Placeholder addresses and sharing can disclose patient details

**P:228–234,316–323**, **W/components/PaystackTestCheckout.tsx:36–39,56–58**. A missing email produces a customer address containing the patient ID on a routable domain, alongside names and a bill number. Checkout also has a shared fallback address. A catch-all mailbox could receive unrelated receipts, or delivery could bounce. Disabling payment-request notification does not establish suppression of every provider message. WhatsApp puts name, bill, amount and link in the external URL before the user presses Send.

Use fictional, opaque customer aliases in a controlled test sink, confirm delivery rules and minimize metadata. For real use require an appropriate verified recipient. Confirm the intended phone and minimize message contents before opening another service.

### S7 · Low · The cashier can see a false sharing confirmation

**W/components/PaystackTestCheckout.tsx:36–40,55–58,70**, **W/app/(dashboard)/cashier/invoices/[id]/page.tsx:135–145**. A browser can block a new tab after an asynchronous request or deny clipboard access. The UI can still report success. Show a persistent open/copy fallback and confirm clipboard completion before reporting success.

**Checks that held.** Sample uses authenticated encryption and a TEST key check (P:24–60,177–185). Raw webhook bytes are captured in **B/index.ts:97–103** and checked with SHA-512 HMAC before lookup (P:133–149). Hosted verification checks reference, domain, currency and amount. Bank transfer goes through hosted checkout (P:219–236). The three migration directories under `packages/emr-backend/prisma/migrations/` are `20261230190000_paystack_test` (SQL lines 26–30, unique reference and one pending row per bill), `20261231190000_paystack_channel` (2–3, channel constraint) and `20261231200000_paystack_terminal` (2–6, unique request ID and terminal channel). These constraints do not couple settlement to the ledger. #240 removes the list parameter issue at P:275–276. An empty list does not prove a terminal transaction works.

## Cloud staging

### C1 · High · A TEST payment can change an ordinary staging bill

**B/services/cloudPilotScope.ts:47–52**, **B/services/cloudCashierCheckout.ts:16–24,45–46**, **B/services/cloudInvoiceCollection.ts:34–40,118–130**. On enabled staging the fixture decision accepts ordinary identifiers. Even with the amount, payment-type, balance and no-encounter checks, a fictional registration invoice intended for another QA exercise can be cleared by simulated funds. Hospital enablement alone cannot distinguish those records. Require an explicit test marker on both patient and bill at reservation and posting, keep TEST totals separate and hold any order whose eligibility changes.

### C2 · High · The open-order check and manual collection are separate transactions

**B/controllers/paymentsController.ts:318–329**, **B/services/cloudCashierCheckout.ts:16–18,31–46,53–63**, **B/services/cloudInvoiceCollection.ts:14–15,34–40,118–130**. A cashier checks for an open order and sees none. A second cashier opens and receives a link before the first cashier locks the invoice and records cash. Both can now collect. The balance recheck can hold the later posting for review, but cannot recall a delivered link. Lock the invoice first and repeat the unresolved-order check inside manual collection under the same serialization rule as checkout. Test both orderings, including cancellation and a late webhook.

### C3 · Medium · Gate combinations disagree about which operations are available

**B/services/cloudPilotScope.ts:4–5,15–44**, **B/controllers/paymentsController.ts:291–297,321–329**, **B/controllers/cloudMerchantController.ts:32–37,434–444**, **B/services/cloudCashierCheckout.ts:16–24**. The expression is effectively (automatic OR posting) AND scoped hospital. I found no posting-flag-only admission of a non-enabled staging hospital through this check. But for an enabled hospital, automatic alone can advertise checkout while posting refuses it. Posting alone can show the automatic UI while key verification takes the older path and the manual guard is off. Define one capability for automatic checkout and reject incomplete configurations. Keep reconciliation available for existing orders. Test all four flag combinations against enabled, disabled and absent rows.

**Scope evidence.** Migration `cloud/sql/152_horama_paystack_test_hospitals.sql:13–18,21–35` forces row security, limits API reads to the current hospital and uses an invoker-rights owner helper. The staging service checks the database, role membership, privileged-role exclusions and an active list row. These SQL changes depend on trusted tenant selection. I reviewed the 141–151 migration set including the expanded database guards in 141, 142, 144–146, 148, 149 and 151. Database eligibility to install tables is distinct from permission to post for a hospital. The old isolated-database branch remains at scope lines 22–23. Handover line 31 reports the old services and volumes removed.

### C4 · Medium · First enrollment trusts the application’s actor selection

**cloud/sql/153_merchant_first_factor.sql:7–22**, **cloud/sql/150_merchant_keys.sql:12–18,25–34,35–50**, **B/controllers/cloudMerchantController.ts:19–31,148–158**, **B/services/cloudMerchantMfa.ts:30–38,72–82**. The HTTP handler confirms the password and uses the signed-in ID. The definer function uses a fixed search path, qualified objects, an enabled hospital and a context-bound owner INSERT policy. Public execution is revoked. The composite foreign key ties the user to the selected hospital, uniqueness prevents replacement and triggers record changes.

The database contract still accepts an actor argument without independently checking active admin status or authenticated ownership. An API integration error supplying another local administrator’s ID can reserve that person’s first enrollment, leaving the intended user unable to enroll. There is no hospital parameter and no direct cross-hospital route demonstrated with a correct context. The context comes from the API connection (**B/lib/prisma.ts:27–40**), so this is not independent proof of identity against a mis-scoped connection. Validate active role and trusted actor binding at the privileged boundary. Test wrong actor, wrong hospital, disabled hospital, duplicate and simultaneous first enrollment with disposable fixtures.

### C5 · Medium · Email confirmation shares the password recovery mailbox

**B/controllers/cloudAdminRecovery.ts:48–75**, **B/controllers/cloudMerchantController.ts:48–66,76–93,126–145**, **B/services/cloudMerchantMfa.ts:40–62**, **cloud/sql/154_merchant_email_codes.sql:5–22**. The same mailbox can recover the administrator account and authorize payment changes. Even an enrolled administrator can use email for ordinary changes. An outstanding code is scoped to hospital and actor, without a password revision, recipient or operation. A code requested before an account reset can remain valid for a different change within the same window. Keep this option TEST-only. Require an independent enrolled factor for sensitive production changes. Bind the challenge to operation, account revision and recipient, invalidate on recovery, and use a server-keyed verifier rather than a plain digest of a short code.

**Controls that held.** A random six-digit value is hashed with hospital and actor using SHA-256. The conditional upsert permits replacement only after more than a minute, resets the attempt count and replaces the old digest. Expiry is ten minutes. A well-formed email attempt increments the counter under a row lock, up to five, with timing-safe comparison and consumption in the same transaction. Authenticator checks come first. Email cannot activate a factor. Issuance and confirmation share ten password reservations per 15 minutes. These limits are distinct. A delivery failure occurs after the database write, so a retry can encounter the cooldown even without delivery.

### C6 · Medium · Rehearsal checks assume an empty rollout

**staging-qa/paystack-test-rollout.cjs:43–58,68–75,80–83**. The first active hospital must return zero visible switch rows and zero factors. If that hospital was already enabled, the next rehearsal can fail on correct data. If a different hospital was enabled, the script can still print “nothing switched on”. Any insert error counts as denial, including a duplicate row. The comment promises an enrollment refusal test, but no such call appears. The five-table check omits migration 154.

Compare against the restored baseline, check explicit enabled and disabled fixtures, assert the expected permission error and verify factor and email-code isolation. Include 154 and test that rehearsal preserves existing settings. A historical PASS does not establish those properties.

### C7 · Medium · Rollout can commit a migration without recording it

**staging-qa/paystack-test-rollout.cjs:24–41,62–87**. Installation and the ledger insert run in separate sessions. Interruption between them leaves an installed object with no matching ledger row. Retrying can fail on existing objects after earlier files have committed. Apply also accepts a separate invocation without matching proof of a backup and successful drill. Put each ledger insert inside its migration transaction, serialize runs, record checksums, and require matching backup and rehearsal evidence. Use a unique private drill database and refuse to remove an unowned copy. Lines 64 and 77 currently drop a fixed name. Keep disarming the job after use. The handover records a rehearsal and disarm, not a reported failure.

**Other rollout paths.** Enable/disable validates the slug and calls the owner helper (84–90). Find is a bounded read with a restricted search alphabet (91–97). #226 adds the lookup. #227 records the rollout on main. No rollout command was executed for this review.

### C8 · Low · Connection feedback can unnecessarily spend another code

**B/controllers/cloudMerchantController.ts:434–444,469–473**, **B/services/cloudMerchantCredentials.ts:108–117,133–159**, **W/components/settings/CloudMerchantConnections.tsx:50,67,96**. #230 checks a supplied automatic Paystack key before confirmation, but omitting the field skips that check. The server can consume the code and reject the missing key later. Conversely, the UI advises obtaining a fresh code even for malformed keys rejected before consumption. Validate all local inputs first and distinguish local correction from post-confirmation failure.

**Key-only check.** #223 changes the web form. #225 brings the automatic server path onto staging. The read-only transaction list accepts an empty successful array and rejects listed non-test rows. This shows API acceptance, not merchant ownership, collection-only permissions or webhook readiness. The factor key fallback in **B/services/cloudMerchantCredentials.ts:20–35** prefers a mounted ring and rejects overlap with merchant keys. A single environment value has no previous-key history. Verify restore and rotation with disposable factors before replacing it.

### C9 · Low · An owner switch can leave stale Settings navigation

**W/lib/paystackTest.ts:8–18**, **W/components/settings/TabbedSettingsView.tsx:20,33–34,47–61**. The module caches a successful false or true result for the page lifetime. Enabling a hospital while its administrator stays in the app can leave Online payments missing until reload. Cache per authenticated hospital and refresh on Settings entry or account change. Server checks must remain authoritative.

## Passwords and Settings across all three branches

**Production verdict for #235: hold.** GitHub reports passing clinical and sdk checks. Neither establishes the password lifecycle or session behavior below. I found no new payment code or database change in the proposed live diff. Settings reorganizes the existing panels and filters the permissions section (**W/components/settings/TabbedSettingsView.tsx:28–45**). The main release concerns are the new password contract and what the window promises. P1–P3 distinguish existing server behavior from new UI or validation. No change has been made to live Horama.

### P1 · Medium · Successful change can leave the effective password unchanged

**B/controllers/authController.ts:191–207** (Sample and #235), **226–242** (Cloud), **W/components/ChangePasswordModal.tsx:18–20,43–47** (all three). The new rule compares strings and accepts up to 128 JavaScript string units. The existing bcrypt implementation uses at most 72 input bytes. Two distinct long values can have identical effective input. A user making a suffix-only change sees success but their previous password still works. Multibyte input reaches the limit sooner.

Enforce one documented byte-aware policy on all new writes. Check effective reuse against the stored verifier, preserve legacy sign-in and provide a clear migration path. Cover the byte boundary, multibyte input, unchanged values and the UI limit in regression tests.

### P2 · Medium · Staff creation, administrator reset and email links apply different rules

**B/controllers/usersController.ts:27–29,103,226–238** (Sample and #235), **28–30,110,234–245** (Cloud). Creation checks presence and administrative reset accepts four characters. The live branch forms also use four at **W/app/(dashboard)/admin/users/page.tsx:403** and **W/app/(dashboard)/proprietor/users/page.tsx:415**. Cloud initial setup uses 10–128 (**B/controllers/cloudAdminSetupController.ts:140–145**). Cloud recovery requires 12 trimmed characters and at most 72 bytes (**B/controllers/cloudAdminRecovery.ts:62–74**). Neither the assisted reset nor email reset applies the new different-from-current test.

A staff account can be assigned a password that the same user cannot choose in Change password. Conversely a change accepted by that window may fail recovery validation. These are pre-existing paths outside the six new server lines. Share a server validator and consistent UI hints. Document any deliberately stronger recovery requirement and ensure temporary credentials require replacement.

### P3 · Medium · “Signed out on every device” overstates the guarantee

**W/components/ChangePasswordModal.tsx:60–68,87** (all), **B/controllers/authController.ts:11–19,201–215** and **B/middleware/authMiddleware.ts:31–51** (Sample and #235). Cloud equivalents are **B/controllers/authController.ts:236–250**, **B/middleware/authMiddleware.ts:58–65** and **B/lib/adminSession.ts:10–21**. Enterprise changes the hash and then deletes refresh tokens separately. Existing access tokens remain valid until expiry (default 15 minutes). Cloud has an extra revision check for administrators, not all staff.

A second workstation can continue using an existing session after the user sees the logout notice. A database error between writes can also leave a changed password and active refresh sessions while the form reports failure. This behavior predates #235. Commit the password and revocation together, enforce session invalidation across HTTP and connected sockets and handle uncertain responses honestly. Verify two concurrent devices, refresh during reset and failure between writes before approving release.

### P4 · Low · The password window lacks keyboard focus containment

**W/components/ChangePasswordModal.tsx:49–53,73–93,106–107** (all). Escape and initial focus are handled. The custom modal marks itself modal without making the surrounding page inert or cycling focus. A keyboard user can tab past the last action into the covered page. Use a native modal dialog or a tested focus manager and restore focus to the launcher. Check forward and reverse tab order and Escape.

## Recheck order

1. Keep #235 open for the password and session fixes, or split presentation into an independently tested change. Require owner approval before production.
2. In disposable Sample fixtures, interrupt posting after each financial write, retry duplicate callbacks, interleave manual payment and provider success, and deliver a late success after cancellation. Assert one financial result per reference and no lost wallet balance.
3. In Cloud fixtures, exercise enabled and disabled hospitals, both flag states, factor ownership, emailed-code expiry, concurrent use, and an interrupted migration rehearsal. Keep live processing blocked.
4. Require provider confirmation and a supervised TEST terminal result before advertising terminal support. Sample has no automated payment gate at the reviewed revision.
