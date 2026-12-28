# Owner guide for the automatic Paystack TEST pilot

[Hospital A sign-in](https://pilot-web-payment-pilot.up.railway.app/login?hospital=payment-pilot-a) · [Railway pilot](https://railway.com/project/d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea)

Only the owner runs these commands. Use a private, unrecorded terminal with no screen sharing, logging or saved SSH session. Never send any output containing credentials, setup keys or codes to an assistant. Use separate devices or browser profiles for each staff member. All staff and patients are fictional. Never use live keys, real money or patient details. Keep credentials, authenticator codes, checkout links and QR images out of messages and records.

Use the [Railway CLI](https://docs.railway.com/cli/ssh) on your own computer. Run `railway login` if necessary. With owner access, connect to the pilot by running this line. Follow the Railway prompt to register your SSH key if required.

```sh
railway ssh --project d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea --environment payment-pilot --service pilot-api
```

## Before the session

- Owner — confirm the revised standard TEST credential flow has been reviewed, the public X-Real-IP overwrite check passes and each administrator has their own working authenticator. Use only the isolated pilot. Keep the session private and supervised.
- Hospital — use a dedicated Paystack TEST account without another webhook integration. A standard Test Secret Key can grant wider sandbox permissions. Prepare one successful fictional NGN test transaction reference for connection proof. If none exists, create a fictional transaction through a hospital-owned Paystack test payment page first.
- Owner — existing staff can reuse their logins. For a new cashier run `node /app/pilot/owner.cjs issue pilot-cash` in the private pilot-api shell with only that person present. Then run `node /app/pilot/owner.cjs open` for a supervised two-hour window.

## Confirm one fictional invoice

1. Hospital administrator — in Settings → Payment Integrations select Test connection. Enter the hospital’s Test Secret Key privately, the one-time proof reference, your EMR password and current authenticator code. Check the sandbox confirmation.
2. Administrator — copy the generated URL into Paystack → Settings → API Keys & Webhooks → Test Webhook URL. Save. Replacing a connection changes this URL.
3. Cashier — sign in as **pilot-cash**, select Process on a pending fictional CI invoice and choose Create test link. Open the hosted TEST checkout or scan the QR code privately.
4. Hospital tester — complete only the fictional TEST checkout. Cashier — wait for the balance to update and check the receipt history. Confirm exactly one receipt and one payment against the correct invoice. If delayed, check reconciliation and stop. Never collect again based on a timeout or screenshot.
5. Owner — check that no TEST payment is pending. Keep the window open while waiting and never replace a connection while a link is open. Escalate unresolved payments before cleanup.
6. Administrator — remove the Test Webhook URL, disconnect in the EMR and rotate the Paystack TEST key privately. Owner — run `node /app/pilot/owner.cjs close` and record only redacted outcomes.

The cashier never types a transaction reference. This pilot does not verify ordinary bank transfers or terminal payments. Live payments remain blocked.
