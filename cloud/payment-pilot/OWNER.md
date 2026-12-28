# Paystack TEST in Zakatech EMR Cloud staging

[EMR Cloud staging sign-in](https://cloud-horama-web-staging.up.railway.app/login?hospital=payment-pilot-a)

Select **Paystack TEST hospital** on the normal Cloud staging login page, or use the link above. Check for the fictional hospital label before entering credentials. Use the existing test staff accounts. No platform passkey, Railway commands or two-hour window are required. The administrator still confirms sensitive changes with the hospital payment authenticator. Test sessions are scoped to the browser tab.

## Before using hospital credentials

- The last independent review covered a supervised window. Recheck continuous staging access, tenant switching, callback routing and credential handling before entering a hospital key.
- Use only a dedicated Paystack TEST account with no existing integration. Keep the successful fictional NGN payment reference for the initial connection proof. Never send keys, passwords, QR images, codes or card details to support.

## Confirm one fictional invoice

1. Hospital administrator — in Settings → Payment Integrations select Test connection. Enter the hospital’s Test Secret Key privately, the one-time proof reference, your EMR password and current authenticator code. Check the sandbox confirmation.
2. Administrator — copy the generated URL into Paystack → Settings → API Keys & Webhooks → Test Webhook URL. Save. Replacing a connection changes this URL.
3. Cashier — sign in as **pilot-cash**, select Process on a pending fictional CI invoice and choose Create test link. Open the hosted TEST checkout or scan the QR code privately.
4. Hospital tester — complete only the fictional TEST checkout. Cashier — wait for the balance to update and check the receipt history. Confirm exactly one receipt and one payment against the correct invoice. If delayed, check reconciliation and stop. Never collect again based on a timeout or screenshot.
5. Owner — check that no TEST payment is pending. Never replace a connection while a link is open. Escalate unresolved payments before cleanup.
6. Administrator — remove the Test Webhook URL, disconnect in the EMR and rotate the Paystack TEST key privately. Sign out. Record only redacted outcomes.

The cashier never types a transaction reference. This pilot does not verify ordinary bank transfers or terminal payments. Live payments remain blocked.
