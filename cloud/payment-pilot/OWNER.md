# Owner guide for the automatic Paystack TEST pilot

[Hospital A sign-in](https://pilot-web-payment-pilot.up.railway.app/login?hospital=payment-pilot-a) · [Railway pilot](https://railway.com/project/d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea)

## One-time platform owner approval

1. On a private device, open the [owner controls](https://pilot-api-payment-pilot.up.railway.app/pilot-owner) and select **Create owner passkey**. Use your device’s normal identity confirmation.
2. Click **Copy public registration**. Approve only the registration you just created. Keep it out of chat. Never paste a value from anyone else.
3. In the isolated Railway project select **payment-pilot → pilot-api → Variables → New Variable**. Set `PILOT_OWNER_PUBLIC` to that registration. Deploy the variable change on pilot-api only, with no pending payments. This contains only the credential ID and public key. Your private passkey stays on your device.
4. Refresh the controls and sign in. Only the approved passkey works. The hospital proprietor and administrator cannot control the session. Restrict project changes to the platform owner. For a lost passkey, remove the variable, deploy and repeat enrollment. Removing approval disables owner web access but does not end an existing window.

## Routine access

Use **Open Pilot** and **Close Pilot** on the owner controls page. A second open cannot extend an active window. Sign in again after five minutes. The supervised window still expires after two hours, including if there are pending payments. Signing out does not close it. The owner can use the existing emergency terminal close if dashboard access is lost. Never send credentials, authenticator codes or QR images to anyone.

## Before the session

- Owner — confirm the revised standard TEST credential flow has been reviewed, the public X-Real-IP overwrite check passes and each administrator has their own working authenticator. Use only the isolated pilot. Keep the session private and supervised.
- Hospital — use a dedicated Paystack TEST account without another webhook integration. A standard Test Secret Key can grant wider sandbox permissions. Prepare one successful fictional NGN test transaction reference for connection proof. If none exists, create a fictional transaction through a hospital-owned Paystack test payment page first.
- Owner — existing staff can reuse their logins. For a new cashier run `node /app/pilot/owner.cjs issue pilot-cash` in the private pilot-api shell with only that person present. Then select **Open Pilot** for a supervised two-hour window.

## Confirm one fictional invoice

1. Hospital administrator — in Settings → Payment Integrations select Test connection. Enter the hospital’s Test Secret Key privately, the one-time proof reference, your EMR password and current authenticator code. Check the sandbox confirmation.
2. Administrator — copy the generated URL into Paystack → Settings → API Keys & Webhooks → Test Webhook URL. Save. Replacing a connection changes this URL.
3. Cashier — sign in as **pilot-cash**, select Process on a pending fictional CI invoice and choose Create test link. Open the hosted TEST checkout or scan the QR code privately.
4. Hospital tester — complete only the fictional TEST checkout. Cashier — wait for the balance to update and check the receipt history. Confirm exactly one receipt and one payment against the correct invoice. If delayed, check reconciliation and stop. Never collect again based on a timeout or screenshot.
5. Owner — check that no TEST payment is pending. Keep the window open while waiting and never replace a connection while a link is open. Escalate unresolved payments before cleanup.
6. Administrator — remove the Test Webhook URL, disconnect in the EMR and rotate the Paystack TEST key privately. Owner — select **Close Pilot**, confirm **Closed** and record only redacted outcomes.

The cashier never types a transaction reference. This pilot does not verify ordinary bank transfers or terminal payments. Live payments remain blocked.
