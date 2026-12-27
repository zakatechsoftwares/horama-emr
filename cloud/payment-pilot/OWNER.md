# Owner guide for the manual TEST pilot

[Hospital A sign-in](https://pilot-web-payment-pilot.up.railway.app/login?hospital=payment-pilot-a) · [Railway pilot](https://railway.com/project/d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea)

Only the owner runs these commands. Use a private, unrecorded terminal with no screen sharing, logging or saved SSH session. Never send any output containing credentials, setup keys or codes to an assistant. Use separate devices or browser profiles for each staff member. All staff and patients are fictional. Skip provider setup. No keys, payment authenticator, real money or cards.

Use the [Railway CLI](https://docs.railway.com/cli/ssh) on your own computer. Run `railway login` if necessary. With owner access, connect to the pilot by running this line. Follow the Railway prompt to register your SSH key if required.

```sh
railway ssh --project d2eb089e-1a67-4ea4-8886-8ca6bf18b7ea --environment payment-pilot --service pilot-api
```

## Rehearse one payment

1. Owner — use the private pilot-api shell above. If the cashier has no login yet, run `node /app/pilot/owner.cjs issue pilot-cash` privately with that cashier. Issuing again cannot replace a login. For a lost login, verify identity before using `revoke pilot-cash` then `replace pilot-cash` with the same command.
2. Owner — run `node /app/pilot/owner.cjs open` for a supervised two-hour window. Give the cashier a separate fictional hospital ledger showing a successful TEST payment, its method, exact invoice amount and unique fictional reference.
3. Cashier — sign in as **pilot-cash**, choose a pending fictional invoice and click **Process**. Match the amount, status and reference against the independent TEST ledger. Ignore patient screenshots. Stop if anything differs.
4. Cashier — choose bank transfer, external POS or Paystack link, enter the amount and reference, tick the confirmation and select **Record verified payment**. Check the receipt, cashier name and remaining balance. If the connection drops, check receipt history before retrying.
5. Owner — reconcile the receipt with the TEST ledger and run `node /app/pilot/owner.cjs close`. Revoke temporary access after the pilot. If any Paystack TEST key was previously connected, rotate it privately in Paystack.

This checks manual recording only. No automated verification, checkout or provider refunds. Live payments remain blocked.
