# Owner guide for the private Paystack TEST session

[Hospital A sign-in](https://pilot-web-payment-pilot.up.railway.app/login?hospital=payment-pilot-a) · [Railway pilot](https://railway.com/project/d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea)

Only the owner runs these commands. Use a private, unrecorded terminal with no screen sharing, logging or saved SSH session. Never send any output containing credentials, setup keys or codes to an assistant. Use separate devices or browser profiles for each staff member. All staff and patients are fictional. The hospital administrator alone enters Paystack TEST credentials.

## 1. Prepare the staff privately

Use the [Railway CLI](https://docs.railway.com/cli/ssh) on your own computer. Run `railway login` if necessary. With owner access, connect to the pilot by running this line. Follow the Railway prompt to register your SSH key if required.

```sh
railway ssh --project d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea --environment payment-pilot --service pilot-api
```

**Already issued an administrator login?** Run `node /app/pilot/owner.cjs pair pilot-admin` to show its pending QR code without changing the password. For the proprietor use `pilot-owner`. Use **Google Authenticator → + → Scan a QR code**. Press Enter to hide it. If the terminal is too small, zoom out and repeat. For manual entry only, replace `pair` with `manual`. Neither command displays an activated factor. Treat the QR code like a password.

For new accounts run the following commands **one at a time** inside the Railway shell. Have only the intended person present for each. The private display clears on Enter or after 90 seconds. Each user should retain their own generated login privately. Do not photograph, paste into chat or record it.

```sh
node /app/pilot/owner.cjs issue pilot-admin
node /app/pilot/owner.cjs issue pilot-owner
node /app/pilot/owner.cjs issue pilot-cash
node /app/pilot/owner.cjs issue pilot-finance
```

- **pilot-admin** is the hospital administrator. **pilot-owner** is the proprietor. For each, verify the person's identity, press Enter after the login password to display the QR code. Scan it with **Google Authenticator → + → Scan a QR code**. Manual fallback uses Time based, SHA-1, 6 digits, 30 seconds. Enable automatic phone time. Press Enter to clear the terminal before changing users.
- **pilot-cash** and **pilot-finance** are the cashier and accountant. They receive separate sign-ins only.
- Issuing again cannot overwrite a login. For lost details, verify identity again, run `node /app/pilot/owner.cjs revoke pilot-admin` and then `node /app/pilot/owner.cjs replace pilot-admin` with the correct ID. Remove any old authenticator entry and activate the new one.

## 2. Open and activate

Once everyone is ready, run `node /app/pilot/owner.cjs open`. The API closes after two hours. Keep the shell available. If you disconnect, reconnect using the same SSH command. The owner must supervise the entire session.

At the sign-in link each administrator signs in with their own staff ID and generated login. Open **Settings → Payment Integrations → Payment authenticator**. Enter the current password and fresh six-digit code, then **Activate authenticator**. Check **Active for this hospital**. Wait for the next code before another action.

## 3. Supervised rehearsal

1. Hospital administrator confirms Paystack TEST mode and uses **Test connection** with the hospital's own restricted key and successful fictional NGN reference. Configure the TEST webhook signing secret privately. Copy the generated callback URL to the TEST dashboard. Stop if the required restricted key or signing secret is unavailable. Never substitute a master or live key.
2. Cashier opens the three ₦123.45 bills and creates test links. The hospital tester cancels one, leaves one pending and completes one privately using only hosted TEST checkout. Confirm a single successful receipt after the signed callback, including on redelivery. Never collect a second time on a held or ambiguous result.
3. Hospital initiates a ₦40 TEST refund in Paystack. Once processed, the accountant requests the credit in **Payments → Test reconciliation** using the refund ID. A different administrator verifies and approves in **Payment Integrations**. Check ₦83.45 paid, ₦40 due, PARTIAL status and one REVERSED credit naming the approver.

## 4. Close

Reconcile before disconnecting. Resolve outstanding links, remove the callback in Paystack, revoke the endpoint and disconnect Paystack in the EMR. The hospital rotates its TEST keys and signing secret. Run these in the private SSH shell, individually. Closing the API does not stop Railway billing.

```sh
node /app/pilot/owner.cjs close
node /app/pilot/owner.cjs revoke pilot-admin
node /app/pilot/owner.cjs revoke pilot-owner
node /app/pilot/owner.cjs revoke pilot-cash
node /app/pilot/owner.cjs revoke pilot-finance
exit
```

If anything is inconsistent, close access, pause testing and report only redacted outcomes. The pilot cannot authorize live payments.
