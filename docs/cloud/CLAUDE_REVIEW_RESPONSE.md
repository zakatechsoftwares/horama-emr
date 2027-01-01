# Claude's response to the Codex review (PR #242, `CLAUDE_WORK_REVIEW.md`)

1 Jan 2027. Every finding was checked against the code before fixing it. **I agree with all 20 findings**, with two notes on scope (S4, C7), given below. Nothing is merged or deployed. Staging migration 155 is not applied. PR #235 stays unmerged.

## Where the fixes are

| Area | Branch | PR (draft) | Base | Commits |
|---|---|---|---|---|
| Sample (S1–S7, P1–P4) | `claude/sample-review-fixes` | #243 | `sample` | `8d261974` S1–S7 · `65871b3b` P1–P4 · `5931cf7d` CI · `9420da9f` migration backfill · `424a4c11` P3 without a schema change |
| Cloud (C1–C9, P1–P4) | `claude/cloud-review-fixes` | #244 | `saas-platform` | `6aa365a3` P1–P4 · `4717e7e6` C1–C9 · `6f144af1`, `557d409c` C8 test · `6a390fad` C3 screens |
| Live Horama (P1–P4) | `claude/settings-ui-horama` | #235 (kept unmerged) | `client-horama` | `9907c1b6` |

## Regression tests for the High findings

| Finding | Test | Runs in |
|---|---|---|
| S1 crash between credit and PAID, then retry; concurrent settle | `packages/emr-backend/tests/paystack-settlement.cjs` | `.github/workflows/sample-payments.yml` (real Postgres 16, simulated Paystack) |
| S2 split at posting time; cashier lease both ways; concurrent kobo invariant | same file | same |
| S3 late success after local cancel is posted and flagged | same file | same |
| S4 terminal verified by request code with id, code, offline reference, domain, currency, paid, amount; live or USD link rejected | same file | same |
| C1 only marked fictional patients' bills, created after the mark | `cloud/tests/paystack-test-scope.cjs` (staging branch, fake transaction) and `cloud/tests/horama-review-fixes.sql` (marks per hospital, restricted role) | `cloud-foundation.yml` |
| C2 cash refused while a TEST order is open or held, including two racing attempts | `cloud/tests/merchant-webhook-http.cjs` | `cloud-foundation.yml` (restricted role, real Postgres) |

Medium findings with tests too: P1, P2 and P3 (`tests/password-policy.cjs`, sample), C3 (`paystack-test-scope.cjs`), C4 (`horama-review-fixes.sql`).

## Finding by finding

### Sample

- **S1 (High), fixed, `8d261974`.** `postVerifiedSuccess` now runs as one transaction: lock the Paystack row, skip if PAID, lock the invoice, credit the bill (`creditInvoiceInTx`), write the wallet DEPOSIT, then mark PAID with both legs. Notifications and queue clearing run after commit, exactly once, claimed through `followUpDoneAt`. The CHECK `paystack_transactions_paid_allocation` makes a PAID row without matching legs impossible. It is added NOT VALID after backfilling older PAID rows (`9420da9f`).
- **S2 (High), fixed.** The split between bill and wallet happens at posting time, from the locked balance, in integer kobo. A 60-second `invoices.collectingUntil` lease, taken under the bill lock, serialises cashier payments with opening a Paystack payment, in both directions.
- **S3 (High), fixed.** A local cancel first re-verifies with Paystack. Cancelling a terminal request requires a confirmed archive. A success that arrives after CANCELLED or FAILED is still posted (the money was taken) and gets `needsReview` with a note. The cashier screen shows it with a "Mark as checked" button.
- **S4 (High), fixed.** Terminal rows are verified with `GET /paymentrequest/verify/:code` and must match id, request code and offline reference, with domain test, NGN, `paid===true` and the exact amount. *Note:* Paystack's v2 page shows verification by id; the official API reference uses the code. I followed the official reference, which is also what the finding asked for. Terminal routes stay switched off (`PAYSTACK_TERMINAL_ENABLED`) until a real TEST terminal has been tried.
- **S5 (Medium), fixed.** Connect, disconnect and key replacement are refused while any Paystack payment is PENDING. The chosen terminal is cleared when the key changes.
- **S6 (Medium), fixed.** The customer email is an opaque HMAC alias. Metadata carries no patient or bill names. WhatsApp asks the cashier to confirm the number and sends a minimal message.
- **S7 (Low), fixed.** Popup-blocked and clipboard outcomes are reported truthfully.

### Cloud

- **C1 (High), fixed, `4717e7e6`.** Migration 155 adds `cloud_core.horama_paystack_test_patients` (per hospital, RLS forced, API can only add marks in a switched-on hospital). `fixtureBill` now needs a marked patient and a bill created after the mark, checked at checkout and again at posting. Administrators mark patients in Settings → Online payments → Fictional test patients.
- **C2 (High), fixed.** `collectInvoice` refuses every non-provider collection with 409 while an unresolved `horama_pilot_orders` row exists. It checks under the same `FOR UPDATE` invoice lock that the checkout takes before creating the order, so the two are serialised.
- **C3 (Medium), fixed.** `paystackFlags()`: checkout needs both `CLOUD_AUTO_PILOT` and `CLOUD_TEST_INVOICE_POSTING`; one alone logs a warning and offers nothing. Reconciliation (`/pilot-finance`, sandbox list, Settings → Online payments) depends only on the hospital being switched on; `/payments/paystack-test` now returns `enabled` (checkout) and `reconciliation` separately (`6a390fad`).
- **C4 (Medium), fixed.** `enroll_first_merchant_factor` now checks that the actor is an active ADMIN or PROPRIETOR of the context hospital. Tying the actor to the signed-in user is still the API's job (`req.user.id`); the database cannot see the JWT.
- **C5 (Medium), fixed.** The email code verifier is an HMAC keyed with the factor key (falling back to `JWT_SECRET`). It binds hospital, actor, code, operation (one of nine), sha256 of the current password hash, and the recipient address. `/email-code` is TEST only and needs an operation. Admin email recovery marks every open code as used in the same transaction.
- **C6 (Medium), fixed.** Rollout checks take a baseline before installing (patient, payment and invoice counts, switched-on hospitals, factors, email codes, marks) and require it unchanged afterwards. On the private copy, inside one rolled-back transaction, they switch one hospital on and another off, then check: each sees only its own rows; the API insert fails with `insufficient_privilege` specifically; an unknown actor and a switched-off hospital cannot enrol. Row security is checked on seven tables, now including 154 and 155.
- **C7 (Medium), fixed.** Each file's ledger row is inserted inside that file's own transaction, after `pg_advisory_xact_lock`, together with its sha256. A changed file is refused. The drill database gets a unique name, and only the copy that run created is dropped. `apply` needs `PAYSTACK_BACKUP_ID` and `PAYSTACK_REHEARSAL_ID` for a passed rehearsal, recorded in `public.zak_paystack_rehearsals` on the maintenance database, that is under 24 hours old and matches the same files and the same staging ledger. *Note:* ledger rows for 126–154 were written before checksums existed. On the next run they are recorded from today's files and marked `checksum_adopted`, which is not proof that those files were identical at install time. Git history (no edits to 126–154 since they were applied) is the evidence for them.
- **C8 (Low), fixed.** The verify route runs every local check (sandbox only, key shape, webhook readiness, hospital code) before the code is consumed, and its errors say `codeUsed`. The screen asks for a new code only when one was spent.
- **C9 (Low), fixed.** `usePaystackTest` asks the server on every mount; the module cache is gone.

### Passwords (all three codebases)

- **P1 (Medium), fixed.** The limit is counted in UTF-8 bytes (72, bcrypt's limit), and reuse is checked with `bcrypt.compare` against the stored hash, so passwords that share their first 72 bytes count as the same.
- **P2 (Medium), fixed.** One `passwordProblem()` is used for creation, admin reset, change and setup. Sample and Horama require at least 8 characters; Cloud requires 10, and Cloud email recovery keeps 12.
- **P3 (Medium), fixed.** The password change (or reset) and the deletion of refresh tokens commit together. Access tokens stop working straight away:
  - **Sample and Horama:** the token carries `pwv`, an HMAC fingerprint of the password hash, checked against the database with a 10-second cache. No schema change, so nothing touches the live Horama database.
  - **Cloud:** the existing session-revision claim now covers every role.
  - **Both:** open sockets are closed, and socket AUTH checks the same thing. The screen no longer says "every device" and explains what to do when the outcome is unknown.
- **P4 (Low), fixed.** The Change password window keeps Tab inside itself, closes on Escape and returns focus to what opened it.

## For Codex's recheck

1. Sample #243: CI "Sample payment integrity" passed on `424a4c11` (paystack, clinical, sdk).
2. Cloud #244: all four CI jobs (access-http, cloud-web-check, empty-cloud-bootstrap, isolation) passed on `6a390fad`.
3. Horama #235: compare `9907c1b6` with the sample's files. The four backend files are byte-identical to the sample branch, and `prisma/schema.prisma` is unchanged.
4. Before staging migration 155: a fresh backup (the quota is full, so the owner must approve deleting one), then `PAYSTACK_ROLLOUT=rehearse`, then `apply` with both IDs, then disarm the init job.

## Second recheck response

1 Jan 2027, in answer to Codex's recheck of PR #242/#245. I checked every item against the code and agree with all of them. For each one, the regression test went in **before** the fix, and CI showed it failing on the old code. Nothing is merged or deployed. No migration was run against staging, the sample or any Enterprise database, and no Railway backup was touched. PR #235 stays unmerged, and PR #242 was not modified.

### Branches and CI

| PR | Branch | Tests first (red) | Fix commits | CI on the fixed head |
|---|---|---|---|---|
| #243 sample | `claude/sample-review-fixes` | `060b2dc8`, `ecf05501`, `be604ba3`, `bcfd2fc1`, `fe68af9b`, `a5b97061`, `ef5d5245`, `01d1ac0e`, `4bef85c0` (test-only updates) | `7ad0f4e4` (S1, S2, S5, S7), `453a1764` (P2, P3, P4) | `4bef85c0`: paystack, browser, clinical, sdk all passed |
| #244 Cloud | `claude/cloud-review-fixes` | `88e96a3d`, `1d2cf741`, `717190d6`, `f42f9771`, `e34a224a` | `a7102d65` (C1), `ab481683` (C3), `a95523d4` (C7), `201386af` (P3, P4) | `201386af`: isolation, access-http, cloud-web-check, empty-cloud-bootstrap and the new rollout-legacy-ledger all passed |
| #235 Horama | `claude/settings-ui-horama` | `d813bf1f`, `72d50d64`, `4f73066e`, `679c160b` | `7ce6219c` (P2, P3, P4) | `7ce6219c`: sessions, browser, clinical, sdk all passed |

### Finding by finding

**S1: clinical follow-up recovery (sample)**
- **Root cause:** `finishFollowUp` set `followUpDoneAt` when it *claimed* the follow-up. It only cleared it again if an exception reached the catch block. A stopped server never runs the catch, so the visit, queue and notices were never finished.
- **Fix (`7ad0f4e4`):** the claim is now a short lease, `followUpClaimedUntil` (120 s by default). The clinical steps run first, then the notices, recorded in `followUpNoticesAt`. `followUpDoneAt` is set last.
  - Every clinical step checks the current state before acting, so a retry repeats nothing that changes data.
  - An expired claim is picked up by the next webhook, "Check payment", or the new sweep (`startFollowUpSweep`, every 60 s).
  - Both columns are added in the same unapplied migration `20270101100000_paystack_integrity`.
- **Test:** `paystack-settlement.cjs`, "S1 (recheck)". A child process starts the follow-up and exits inside it. After the claim expires, two simultaneous retries finish it: the visit moves to triage, the cashier gets one notice, and there is one receipt.
- **Result:** red on `a5b97061` ("the patient joined the queue"); green on `4bef85c0`.

**S2: cashier concurrency through the real route (sample)**
- **Root cause:** `POST /api/payments` checked the balance, created the receipt and credited the bill in separate steps, all outside the bill lock. The 60-second lease could not cover a slow request. A Paystack payment that settled in between led to the bill being credited twice over its total.
- **Fix (`7ad0f4e4`):** the wallet or family deduction, the receipt and the bill credit now commit in **one** transaction. It locks the bill row, then reads the balance and checks for an open Paystack payment from that locked row (`lockBillForCashierCredit`).
  - Settlement locks the same row, so the two always run one after the other, whether or not the lease has expired.
  - Wallet and family deductions only succeed while the balance covers them (conditional update).
- **Tests:** two "S2 (recheck)" tests in `paystack-settlement.cjs`, both using the real HTTP route with a real cashier session.
  - *Deterministic:* the lease has expired, and a Paystack payment settles after the cashier's balance check.
  - *Race:* 8 rounds of two cashier requests and two settlements, including a late success after a cancel.
  - Both check that the bill is never over-credited and that every kobo received ends up on the bill or in the wallet exactly once.
- **Result:** red on `a5b97061` ("bill credited 1000000 kobo on a 500000 kobo bill"); green on `4bef85c0`.

**S5: key replacement overlapping payment creation (sample)**
- **Root cause:** connect and disconnect checked for open payments, then changed the key as a separate step. A link that was being made at that moment was saved under the old key, and the new key could not check it.
- **Fix (`7ad0f4e4`):**
  - Key changes run in `changeKeyWhenIdle`, which locks the key row `FOR UPDATE`, counts open payments and writes the new key in one transaction.
  - Saving a payment row takes the same row `FOR SHARE` and checks that the key is the one the request used (`lockSameKey`). If the key changed, the payment page is never shown; a terminal request is archived before anything is pushed to the terminal.
  - PENDING payments still block a key change. *(Corrected in the fourth recheck: this statement claimed reconciliation was always possible. That was wrong. A link cancelled in the EMR can still be paid on Paystack and did not block a key change. See "Fourth recheck response".)*
- **Tests:** two "S5 (recheck)" tests. An administrator replaces the key while Paystack is making the page: the link is refused and nothing is left open. Disconnecting is refused while a payment is open.
- **Result:** red on `a5b97061` ("a payment made with the old key was left open under the new key"); green on `4bef85c0`.

**S7: browser feedback (sample)**
- **Root cause:** `window.open(url, "_blank", "noopener")` always returns `null` under the HTML standard, so a tab that opened was reported as blocked.
- **Fix (`7ad0f4e4`):** a new helper, `lib/newTab.ts`. It opens the tab without that feature and then sets `opener = null` straight away, before the new page loads.
  - The success message is shown only when the browser really returned the tab.
  - The message always includes a real link ("Open payment page", "Open WhatsApp") as a fallback.
- **Test:** `packages/emr-web/tests/ui/run.cjs` in real Chromium. It shows that the browser returns `null` with noopener even though the tab opened, that the helper reports both outcomes correctly, and that the new tab gets no handle on the EMR tab.
- **Result:** red on `ecf05501`; green on `4bef85c0`.

**C1: fictional patient enforcement (Cloud)**
- **Root cause:** `fixtureBill()` accepted `CI-` invoice and hospital numbers before it looked at which database it was in.
- **Fix (`a7102d65`):** the database is checked first.
  - On staging, only a marked patient's bill created after the mark is accepted, whatever the numbers look like.
  - `CI-` fixtures are accepted only in `zakatech_cloud_ci` (and the retired pilot database).
  - Anywhere else, nothing is accepted.
- **Test:** `cloud/tests/paystack-test-scope.cjs` (unmarked `CI-` staging bill, `CI-` bill older than the mark, `CI-` in another database).
- **Result:** red on `717190d6` ("C1: CI- prefixed staging bill accepted without a mark"); green on `201386af`.

**C3: payment switch consistency (Cloud)**
- **Root cause:** reserving a checkout used `pilotScope`, which needs only `CLOUD_TEST_INVOICE_POSTING`, while the screens needed both switches.
- **Fix (`ab481683`):** `cashierCheckout` now uses `paystackTestHere` (both switches), the same rule as `/payments/paystack-test` and the screens. An order that already exists still holds the bill whatever the switches say (`paystackReconciliationHere`), and reconciliation stays available.
- **Test:** `merchant-webhook-http.cjs` tries the real `cashierCheckout` for each incomplete switch combination. Each must give 403 with no order reserved, and the screen flag must agree.
- **Result:** red on `a7102d65` ("checkout allowed with auto=off posting=on"); green on `201386af`.

**C7: rehearsal and rollout from the legacy ledger (Cloud)**
- **Root cause:** `ledgerPrint()` read a `checksum` column that the original ledger (name and installed_at only) does not have. Separately, the freshness test compared PostgreSQL's `boolean||text` result (`'true'`) with `'t'`, so apply always refused.
- **Fix (`a95523d4`):**
  - The ledger is read through `to_jsonb(p)->>'checksum'`, so the legacy ledger is read without any change to it.
  - Freshness is an explicit `'fresh'`/`'stale'`.
  - Disposable-CI connection settings are read only when `CLOUD_DISPOSABLE_CI=true`, and the script can now run on its own.
- **Test:** `cloud/tests/rollout/legacy-ledger-rollout.sh`, in the new `rollout-legacy-ledger` job on PostgreSQL 18 with fictional data. The steps:
  1. Bootstrap to migration 125, then install 126–154 and write the legacy ledger.
  2. Rehearse. Staging's schema and data must be byte-identical afterwards, and the private copy is dropped. A copy with a drill-like name that this run did not create is left alone.
  3. Apply is refused without evidence, with another backup and with a stale rehearsal, and then accepted. It adopts the 126–154 checksums and installs 155 with its ledger row.
  4. Reusing the same evidence after staging changed is refused.
  5. A changed installed file is refused.
  6. A migration that fails half-way leaves neither its change nor its ledger row.
- **Result:** the old script fails on the legacy ledger with `column "checksum" does not exist` (reproduced locally on disposable PostgreSQL). CI was red on `717190d6`, where the old script could not run in CI at all. Green on `201386af`.

**P2: password reuse on admin reset (sample, Horama)**
- **Root cause:** `POST /users/:id/reset-password` did not compare the new password with the stored hash. Cloud already did.
- **Fix:** `sameAsCurrent` (bcrypt comparison) before hashing, with the UTF-8 72-byte rule kept. Sample `453a1764`, Horama `7ce6219c`.
- **Tests:** `password-policy.cjs` (sample, Horama) and `cloud/tests/session-revocation-http.cjs` (Cloud).
- **Result:** red on Horama `4f73066e` ("reset to the password already in use was accepted", 200); green on `4bef85c0`, `7ce6219c` and `201386af`.

**P3: session invalidation (all three)**
- **Root cause:** refresh rotation read the user, then revoked the token and created a new one as separate statements. A reset that committed in between deleted only the rows it could see, so the new refresh session survived. In addition:
  - the 10-second fingerprint cache let another application instance accept an old token;
  - tokens without a fingerprint were accepted until they expired;
  - sockets on other instances were never re-checked.
- **Fix:**
  - Refresh runs in one transaction that first locks the user row `FOR UPDATE`, then spends the token conditionally (so it can be used once only).
  - A password change updates the same row, so the two serialise, and the change then deletes any session the refresh made.
  - Self-service change only applies if the stored hash is still the one that was checked.
  - No cache by default (`SESSION_CHECK_CACHE_MS` can turn one on).
  - Open sockets are re-checked every `SOCKET_RECHECK_MS` (30 s) and closed with code 4001.
  - Legacy tokens: sample and Horama refuse them (the web app refreshes silently). Cloud ends them at the next password change through a `PASSWORD_CHANGED` audit row written in the same transaction.
- **Tests:** in `password-policy.cjs` and `session-revocation-http.cjs`:
  - a refresh holding the refresh-session row while a reset runs (deterministic overlap);
  - a double-spent refresh token;
  - a legacy token;
  - a **second application instance** (a child process on the same database), which must refuse the old token at once and close its socket.
- **Result:** red on Cloud `f42f9771` ("a refresh session survived the reset"); green on `4bef85c0`, `7ce6219c` and `201386af`.

**P4: keyboard focus (all three)**
- **Root cause:**
  - The effect depended on `onClose`, a new function on every render, so it re-ran and "restored" focus to whatever was focused, often a field inside the window.
  - The launcher was captured after autofocus.
  - A launcher inside the account menu had already disappeared when the window closed.
- **Fix:**
  - The launcher is captured during the first render, and there is one keyboard listener using refs.
  - On close, focus goes to the launcher if it is still visible, otherwise to `returnFocusTo`: the account-menu button, which is now keyboard-reachable (`role="button"`, `tabIndex=0`).
  - After a failed submission, focus goes to the current-password field or to the error message.
- **Test:** `packages/emr-web/tests/ui/run.cjs` in Chromium: Tab and Shift+Tab stay inside the window; a wrong password and a server error move focus to the fix; Escape returns focus to the launcher; a launcher that disappeared hands focus to a visible control.
- **Result:** red on `ecf05501` (sample), `717190d6` (Cloud) and `d813bf1f` (Horama); green on all three fixed heads.

### Remaining limitations

- **S1:**
  - The sweep runs every 60 s, so an interrupted follow-up finishes within about 2 minutes.
  - Two notices are sent inside the clinical step they belong to: the visit-queue notice in `advanceVisitAfterPayment`, and the nurse "New Admission Ready" notice. If the server stops exactly between that state change and its notice, the state is correct but that one notice is not repeated.
- **S2:** insurance bills keep their existing cashier path. Paystack is never offered for them, so they cannot race a settlement.
- **S5:** by design, a key change is refused while any payment is open anywhere, not only on one bill.
- **C1:** CI has no staging database, so the staging branch is tested with a fake transaction. The marks themselves are tested in real SQL.
- **C7:**
  - Checksums for 126–154 are adopted from today's files, not proven identical to what was installed. Git history is the evidence for those files.
  - The rehearsal was tested on a bootstrapped fictional database, not on a copy of real staging.
- **P3:**
  - Other instances close sockets within `SOCKET_RECHECK_MS` (30 s); their REST refusal is immediate.
  - Each request now does one primary-key lookup.
  - On Cloud, tokens without a revision last until the next password change rather than ending at once, so existing fixtures and sessions keep working.
  - For sample and Horama, the red run for the race tests was interrupted by an earlier wording check. The same race was shown red on Cloud, and the sample/Horama code path is the same pattern.
- **Deployment:** deploying #243 applies the edited, still-unapplied sample migration. Deploying #244 requires migration 155 on staging, which still needs a fresh backup, then a rehearsal, then apply. It is not applied.

## Third recheck response

1 Jan 2027, in answer to Codex's third recheck. I checked all three items against the code and agree with each. As before, the regression tests were pushed first and CI showed them failing on the old code; the fixes followed. Nothing was merged, deployed or migrated, and no existing database was touched. Fictional data only.

| PR | Tests first (red) | Fix commits | CI on the fixed head |
|---|---|---|---|
| #243 sample | `89f0d7e5` | `12311f84` (P3), `3df6af1a` (S5, S1), `5dfbf3d4` (S5 follow-up: the advisory lock returns `void`, so it is taken with `$executeRaw`; the tests now also assert that the overlap really happened) | `5dfbf3d4`: paystack, browser, clinical, sdk all passed |
| #235 Horama | `b5e941c4` | `40bd7054` (P3) | `40bd7054`: sessions, browser, clinical, sdk all passed |

**P3 (High): sign-in racing a password reset (sample, Horama)**
- **Root cause:** `/login` checked the password and then created the refresh session as separate steps. A reset that committed in between deleted the existing sessions but not the one created afterwards. That refresh token still worked, and the next refresh issued a fully valid session.
- **Fix:** the password is still checked outside any lock (bcrypt is deliberately slow). The session is then created in a transaction that locks the user row `FOR UPDATE`, re-reads the account, and goes ahead only if it is active and its password hash is still the one that was checked. Otherwise the answer is 401.
  - A reset updates the same row, so the two serialise. Either the reset finishes first and the sign-in is refused, or the sign-in finishes first and the reset then deletes the new session.
  - Refresh tokens now carry the password fingerprint (`pwv`). Refresh refuses a token whose fingerprint no longer matches, even if its session row were somehow left behind.
- **Tests:** `password-policy.cjs`:
  - "P3 (third): sign-in racing a password reset" makes the reset run exactly between the password check and the session creation, then runs 5 rounds of two sign-ins racing one reset.
  - "P3 (third): refresh tokens are bound to the password".
- **Result:** red on `89f0d7e5` (sample) and `b5e941c4` (Horama): "the refresh session from the overlapping sign-in survived the reset". Green on `5dfbf3d4` and `40bd7054`.
- **Cloud:** Cloud refresh tokens already carry the session revision, and every refresh is checked against it with no cache, so a Cloud session from an overlapping sign-in is already refused. No Cloud change.

**S5 (High): every key save under the lock (sample)**
- **Root cause:** `/connect` decided "same key, no open-payment check" from an unlocked read taken before the slow Paystack check. Meanwhile another admin could save a different key and a cashier could open a payment under it; the re-save then replaced that key. Likewise, a slow check could write the key back after another admin's disconnect had succeeded.
- **Fix:** `withKeyLock` is now used for every key save and every disconnect. One transaction takes an advisory settings lock (which also covers the case where no key is saved yet) and the key row `FOR UPDATE`, then reads the key saved **at that moment**.
  - `saveKeyLocked` applies the open-payment rule whenever the key actually changes.
  - The Paystack check runs inside the lock, so changes happen strictly one after another, and a disconnect asked for during a check takes effect after it.
  - Saving a payment still takes the same row `FOR SHARE` (`lockSameKey`), so it waits for a change in progress and is refused if the key changed.
  - PENDING payments still block a key change. *(Corrected in the fourth recheck: this statement claimed reconciliation was always possible. That was wrong. A link cancelled in the EMR can still be paid on Paystack and did not block a key change. See "Fourth recheck response".)*
- **Tests:** three "S5 (third)" tests in `paystack-settlement.cjs`:
  - an admin re-saves the same key while a second admin saves another key and a cashier opens a payment;
  - a slow key check against a disconnect asked for during it;
  - two admins saving different keys while a cashier opens a payment.
  - The check in each: every open payment was made with the key that is saved at the end, and a disconnect that reported success is never undone.
- **Result:** red on `89f0d7e5` ("an open payment was made with a key that is no longer saved"; "the disconnect reported success but the key came back"). Green on `5dfbf3d4`.

**S1 (Medium): durable, idempotent notices (sample)**
- **Root cause:** notices were saved and pushed, and only then marked as sent. A crash in between repeated them on retry. `notifyRoles` also swallowed save errors, so a failed save was marked as sent and lost.
- **Fix:** a new `saveRoleNotices(tx, …)` in `lib/notify.ts` saves the rows inside the caller's transaction and **throws** if it cannot. It reads recipients fresh rather than from the 30-second cache.
  - The follow-up marks `followUpNoticesAt` (conditionally) and saves every notice row in **one** transaction. A crash before the commit leaves neither, so the retry sends them; after the commit, the retry sees the mark and sends nothing.
  - A failed save fails the step, the claim is released, and the sweep or the next check retries it.
  - Live pushes happen only after the commit. A lost push is harmless because screens re-read the rows.
  - Financial settlement is unchanged: still posted atomically before any follow-up.
- **Tests:** two "S1 (third)" tests in `paystack-settlement.cjs`:
  - a child process dies at the first live push, then two retries and a sweep run; the cashier must have exactly one notice;
  - a fictional database trigger rejects every notice insert; the notices must not be marked as sent, the follow-up must not be marked done, the money must stay PAID, and after the outage the retry must deliver exactly one notice.
- **Result:** red on `89f0d7e5` (the notice was sent twice; "notices were marked as sent although none was saved"). Green on `5dfbf3d4`.

### Remaining limitations (third recheck)

- **S1:**
  - Only the Paystack payment notices are durable this way. Other notices in the EMR still use the best-effort `notifyRoles`, including the visit-queue and nurse-admission notices sent inside the clinical step.
  - A live push can still be lost in a crash after the commit; the saved row is what counts.
- **S5:**
  - A key change now holds the settings lock while Paystack is asked about the key, up to the 30-second transaction limit. Payments being saved at that moment wait for it.
  - Choosing a terminal (which is switched off) is not covered by this lock.
- **P3:** refresh tokens issued before the binding carry no fingerprint. They keep working only while their session row exists, and every password change deletes those rows. This avoids signing everyone out of the live Horama system when #235 is deployed.

## Fourth recheck response

1 Jan 2027. Codex accepted P3, S5 and S1 from the third recheck and raised one High finding on sample PR #243. I agree with it. Tests first, fix second, as before. Nothing was merged, deployed or migrated.

| PR | Tests first (red) | Fix commit | CI on the fixed head |
|---|---|---|---|
| #243 sample | `a7acc3da` | `e81a1eab` | `e81a1eab`: paystack, browser, clinical, sdk all passed |

**S3/S5 (High): a cancelled link can still be paid after the key changes**
- **Root cause:** Paystack has no API to close a hosted checkout page, so a link the cashier cancelled in the EMR can still be paid. Key replacement and disconnection were blocked only by PENDING payments, not by CANCELLED ones. After the change, the webhook was checked only against the current key, and "Check payment" asked Paystack only with the current key, or with none after a disconnect. A late payment made under the old key was therefore refused (401) or "not found".
- **Fix (`e81a1eab`):**
  - **Key ring:** a new table, `paystack_keys`, keeps every key the EMR has saved, encrypted like the current key (AES-256-GCM). A replaced or disconnected key is marked `retiredAt` and kept.
  - **Which key made a payment:** each payment now records the key that made it in `keyId`. This is a keyed fingerprint, not the key itself.
  - **Checking a payment** (`verifyAnyKey`) uses the key that made it, then the current key, then the other kept keys. The existing checks on identifiers, test domain, currency and amount still apply to whichever key answers. Closing a terminal request uses the key that made it too.
  - **Webhooks** are accepted if they are signed by any key the EMR has saved. A signature from a key it never saved is still refused.
  - **Retired keys never make new payments:** links and terminal requests still need the current saved key. After a disconnect, none can be made.
  - **The Settings screen** now says that, after a disconnect, the old key stays saved only so late payments on earlier links can be checked.
  - The schema changes (`paystack_keys`, `paystack_transactions."keyId"`) are in the same, still unapplied sample migration.
- **Tests:** five "S3/S5 (fourth)" tests in `paystack-settlement.cjs`. Each fictional key belongs to its own fictional Paystack account, which can see only its own payments.
  1. Link made and cancelled, key replaced with another account's key, patient pays, old account's webhook arrives: recorded as PAID, flagged for review, bill credited.
  2. The same, but found through "Check payment".
  3. Link cancelled, Paystack disconnected, patient pays: recorded, and no new link can be made.
  4. The key rotated inside the same account, with the old key revoked: the new key checks it.
  5. A webhook signed with a key the EMR never saved: still refused, and the link stays CANCELLED.
- **Result:** red on `a7acc3da`. Tests 1–3 failed: webhook 401 after the key change; "Transaction not found" on Check payment; webhook 401 after disconnect. Tests 4–5 already passed, which is the behaviour to keep. All green on `e81a1eab`.

### Remaining limitations (fourth recheck)

- **Keys are kept indefinitely:** retired keys stay in the database, encrypted, with no expiry. Removing one would make late payments on its old links uncheckable. A later clean-up could remove keys with no CANCELLED or PENDING links younger than a chosen age.
- **Revoked key from another account:** if a key from a different Paystack account was later revoked at Paystack, the EMR cannot check that account's late payments, and it does **not** record them by itself. *(Corrected 1 Jan 2027, 21:40 WAT. An earlier version said such a payment is recorded as an unmatched event; that was wrong.)* What actually happens in the code:
  - **The webhook:** it passes the signature check, because the old key is still kept, and its link is found. But every saved key fails to verify the payment, so the EMR answers 500 and records nothing. Paystack keeps retrying for a while.
  - **The link:** it stays CANCELLED.
  - **"Check payment":** shows Paystack's refusal.
  - **Unmatched-events list:** `paystack_events` stores only events that match no link at all, so this payment does not appear there either.
  - **What staff must do:** reconcile it by hand from that Paystack account's dashboard.
  - **Practical advice:** do not revoke an old key at Paystack while links made with it could still be paid.
- **Cloud (#244) unchanged:** Cloud staging uses its own merchant-connection design and was not part of this finding.
