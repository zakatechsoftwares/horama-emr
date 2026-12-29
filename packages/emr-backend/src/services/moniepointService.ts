import { cloudMode } from "../lib/tenant";
import prisma from '../lib/prisma';
import { hospitalBrand } from "../lib/hospitalBrand";

const getApiKeyAndSecret = () => {
  const clientId = process.env.MONIEPOINT_CLIENT_ID;
  const clientSecret = process.env.MONIEPOINT_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("MONIEPOINT_CLIENT_ID and MONIEPOINT_CLIENT_SECRET are not defined in environment variables");
  }

  return { apiKey: clientId, secretKey: clientSecret };
};

export const getAccessToken = async () => {
  if (cloudMode) throw Object.assign(new Error("Shared merchant integration is disabled on Cloud. Use verified external payments; no Zakatech merchant account will be used."), {status: 403});

  const { apiKey, secretKey } = getApiKeyAndSecret();
  const basicAuth = Buffer.from(`${apiKey}:${secretKey}`).toString("base64");

  const baseUrl = process.env.MONIEPOINT_BASE_URL || (process.env.NODE_ENV === "production"
    ? "https://api.monnify.com"
    : "https://sandbox.monnify.com");

  console.log(`[Moniepoint API] Authenticating with ${baseUrl}/api/v1/auth/login`);
  const response = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: "POST",
    headers: {
      "Authorization": `Basic ${basicAuth}`,
      "Content-Type": "application/json"
    }
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Moniepoint/Monnify Authentication failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  if (!data.requestSuccessful || data.responseCode !== "0") {
    throw new Error(`Moniepoint/Monnify Authentication error: ${data.responseMessage}`);
  }

  return {
    accessToken: data.responseBody.accessToken,
    baseUrl
  };
};

// 1. Payment Links
export const generatePaymentLink = async (invoiceId: string | null, amount: number, customerName: string, customerEmail: string, familyProfileId?: string, patientId?: string) => {

  const { accessToken, baseUrl } = await getAccessToken();
  const contractCode = process.env.MONIEPOINT_CONTRACT_CODE;
  if (!contractCode || contractCode === "your_moniepoint_contract_code_here" || contractCode === "12345678") {
    throw new Error("MONIEPOINT_CONTRACT_CODE is not configured. Please retrieve it from your Monnify/Moniepoint Dashboard (Settings > API Keys & Webhooks) and add it to your .env file.");
  }
  // Handle the case where CORS_ORIGIN might be a comma-separated list of URLs
  const corsOrigin = process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',')[0].trim() : "http://localhost:3000";
  const fallbackOrigin = corsOrigin === "*" || corsOrigin === "true" ? "http://localhost:3000" : corsOrigin;
  const redirectUrl = process.env.MONIEPOINT_REDIRECT_URL || `${fallbackOrigin}/payments/callback`;

  const transactionRef = `MNP-LNK-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  console.log(`[Moniepoint API] Initializing transaction for ${customerName} (Ref: ${transactionRef})`);
  const response = await fetch(`${baseUrl}/api/v1/merchant/transactions/init-transaction`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      amount,
      customerName,
      customerEmail: customerEmail || `customer-${transactionRef.toLowerCase()}@example.com`,
      paymentReference: transactionRef,
      paymentDescription: `EMR Invoice Payment - ${invoiceId || (patientId ? "Patient Wallet Deposit" : "Family Deposit")}`,
      currencyCode: "NGN",
      contractCode,
      redirectUrl,
      paymentMethods: ["CARD", "ACCOUNT_TRANSFER"]
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Moniepoint generatePaymentLink API failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  if (!data.requestSuccessful || data.responseCode !== "0") {
    throw new Error(`Moniepoint generatePaymentLink API error: ${data.responseMessage}`);
  }

  const paymentUrl = data.responseBody.checkoutUrl;

  const transaction = await prisma.moniepointTransaction.create({
    data: {
      invoiceId: invoiceId ?? undefined,
      familyProfileId,
      patientId,
      amount,
      transactionRef,
      paymentUrl,
      status: "PENDING"
    }
  });

  return { transactionRef, paymentUrl, transactionId: transaction.id };
};

// 2. POS Terminal Push
export const pushPaymentToTerminal = async (invoiceId: string | null, amount: number, reference: string, familyProfileId?: string, patientId?: string) => {

  const { accessToken, baseUrl } = await getAccessToken();
  const terminalId = process.env.MONIEPOINT_TERMINAL_ID;
  if (!terminalId || terminalId === "MP_POS_DEFAULT" || terminalId === "your_pos_terminal_id_here" || terminalId === "MP_POS_778899") {
    throw new Error("MONIEPOINT_TERMINAL_ID is not configured. Please set your physical POS Terminal ID in your .env file (found on receipt or machine settings) to push payments.");
  }

  const transactionRef = `MNP-POS-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  console.log(`[Moniepoint API] Pushing NGN ${amount} to Terminal ${terminalId} (Ref: ${transactionRef})`);
  
  const payload = {
    terminalId,
    amount,
    paymentReference: transactionRef,
    paymentDescription: `EMR POS Payment - ${invoiceId || (patientId ? "Patient Wallet Deposit" : "Family Deposit")}`
  };

  let response = await fetch(`${baseUrl}/api/v1/pos/push`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  let data: any;
  if (!response.ok) {
    console.warn(`[Moniepoint API] /api/v1/pos/push failed, trying fallback /api/v1/terminal-payment/push...`);
    const fallbackResponse = await fetch(`${baseUrl}/api/v1/terminal-payment/push`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    });

    if (!fallbackResponse.ok) {
      const errText = await fallbackResponse.text();
      throw new Error(`Moniepoint pushPaymentToTerminal API failed: ${fallbackResponse.statusText} - ${errText}`);
    }
    data = await fallbackResponse.json();
  } else {
    data = await response.json();
  }

  if (!data.requestSuccessful || data.responseCode !== "0") {
    throw new Error(`Moniepoint pushPaymentToTerminal API error: ${data.responseMessage}`);
  }

  const transaction = await prisma.moniepointTransaction.create({
    data: {
      invoiceId: invoiceId ?? undefined,
      familyProfileId,
      patientId,
      amount,
      transactionRef,
      status: "PENDING"
    }
  });

  return { transactionRef, terminalId, transactionId: transaction.id };
};

// 3. Dynamic Virtual Account (Transfers) - Option A: Secure, Automated Virtual Accounts
export const generateDynamicAccount = async (invoiceId: string | null, amount: number, customerName: string, familyProfileId?: string, patientId?: string) => {

  const { accessToken, baseUrl } = await getAccessToken();
  const contractCode = process.env.MONIEPOINT_CONTRACT_CODE;
  if (!contractCode || contractCode === "your_moniepoint_contract_code_here" || contractCode === "12345678") {
    throw new Error("MONIEPOINT_CONTRACT_CODE is not configured. Please retrieve it from your Monnify/Moniepoint Dashboard (Settings > API Keys & Webhooks) and add it to your .env file to generate dynamic transfer accounts.");
  }

  const transactionRef = `MNP-DVA-${Date.now()}-${Math.floor(Math.random() * 10000)}`;

  console.log(`[Moniepoint API] Generating Dynamic Account for ${customerName} (Ref: ${transactionRef})`);

  const response = await fetch(`${baseUrl}/api/v2/bank-transfer/reserved-accounts`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      accountReference: transactionRef,
      accountName: `${await hospitalBrand("Horama")} - ${customerName}`,
      currencyCode: "NGN",
      contractCode,
      customerEmail: `customer-${transactionRef.toLowerCase()}@example.com`,
      customerName,
      getAllAvailableBanks: true
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Moniepoint generateDynamicAccount API failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  if (!data.requestSuccessful || data.responseCode !== "0") {
    throw new Error(`Moniepoint generateDynamicAccount API error: ${data.responseMessage}`);
  }

  const accounts = data.responseBody.accounts || [];
  if (accounts.length === 0) {
    throw new Error("No virtual accounts returned from Moniepoint/Monnify");
  }

  const primaryAccount = accounts[0];
  const bankName = primaryAccount.bankName || "Moniepoint MFB";
  const accountName = primaryAccount.accountName || `${await hospitalBrand("Horama")} - ${customerName}`;
  const accountNumber = primaryAccount.accountNumber || "8000000000";

  const transaction = await prisma.moniepointTransaction.create({
    data: {
      invoiceId: invoiceId ?? undefined,
      familyProfileId,
      patientId,
      amount,
      transactionRef,
      status: "PENDING"
    }
  });

  return { transactionRef, bankName, accountName, accountNumber, transactionId: transaction.id };
};

// Common Webhook Handler
//
// Payment providers retry webhooks on timeout as routine behavior — the same
// "PAID" callback for the same transactionRef can arrive more than once. Returns
// null when this call didn't actually cause a PENDING/FAILED -> PAID transition
// (already paid, or lost a race to a concurrent delivery of the same webhook), so
// callers know not to re-credit the invoice/family account a second time.
export const handleWebhookCallback = async (transactionRef: string, status: "PAID" | "FAILED", amountPaid: number) => {
  if (cloudMode) throw Object.assign(new Error("Legacy payment callbacks are disabled on Cloud"), {status: 403});
  const transaction = await prisma.moniepointTransaction.findUnique({
    where: { transactionRef }
  });

  if (!transaction) throw new Error("Transaction not found");

  if (status === "PAID") {
    // Atomic conditional update: only transitions rows that are NOT already PAID.
    // If two deliveries of the same webhook race each other, Postgres serializes
    // the two UPDATEs on this row — only one can match `status: { not: "PAID" }`
    // and actually flip it; the other gets count: 0.
    const result = await prisma.moniepointTransaction.updateMany({
      where: { id: transaction.id, status: { not: "PAID" } },
      data: { status: "PAID" },
    });
    if (result.count === 0) return null;
    return { ...transaction, status: "PAID" as const };
  }

  const updatedTx = await prisma.moniepointTransaction.update({
    where: { id: transaction.id },
    data: { status }
  });

  return updatedTx;
};

// 3. Disbursements (Payouts)
export const disburseFunds = async (amount: number, bankCode: string, accountNumber: string, narration: string, reference: string) => {

  const { accessToken, baseUrl } = await getAccessToken();
  const sourceAccountNumber = process.env.MONIEPOINT_WALLET_ACCOUNT || "1234567890"; // Wallet to debit

  // If bankCode is actually a Bank Name, map it to NIP code
  let resolvedBankCode = bankCode;
  if (BANK_NIP_CODES[bankCode]) {
    resolvedBankCode = BANK_NIP_CODES[bankCode];
  }

  console.log(`[Moniepoint API] Executing single transfer of NGN ${amount} to ${accountNumber} (Bank NIP: ${resolvedBankCode})`);
  const response = await fetch(`${baseUrl}/api/v2/disbursements/single`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      amount,
      reference,
      narration,
      destinationBankCode: resolvedBankCode,
      destinationAccountNumber: accountNumber,
      currency: "NGN",
      sourceAccountNumber
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Moniepoint Disbursement API failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  if (!data.requestSuccessful || data.responseCode !== "0") {
    throw new Error(`Moniepoint Disbursement API error: ${data.responseMessage}`);
  }

  return { success: true, reference, status: data.responseBody.status };
};

export const BANK_NIP_CODES: Record<string, string> = {
  "Access Bank": "044",
  "Citibank": "023",
  "Ecobank": "050",
  "FCMB": "214",
  "Fidelity Bank": "070",
  "First Bank": "011",
  "Globus Bank": "103",
  "GTBank": "058",
  "Heritage Bank": "030",
  "Keystone Bank": "082",
  "Kuda Bank": "50211",
  "Moniepoint": "50515",
  "Opay": "100004",
  "Palmpay": "100033",
  "Polaris Bank": "076",
  "PremiumTrust Bank": "105",
  "Providus Bank": "101",
  "Stanbic IBTC": "221",
  "Standard Chartered": "068",
  "Sterling Bank": "232",
  "SunTrust Bank": "100",
  "Taj Bank": "302",
  "Titan Trust Bank": "102",
  "UBA": "033",
  "Union Bank": "032",
  "Unity Bank": "215",
  "Wema Bank": "035",
  "Zenith Bank": "057"
};

export const validateAccount = async (bankName: string, accountNumber: string) => {

  const bankCode = BANK_NIP_CODES[bankName] || bankName;

  const { accessToken, baseUrl } = await getAccessToken();
  const response = await fetch(`${baseUrl}/api/v2/disbursements/account/validate?accountNumber=${accountNumber}&bankCode=${bankCode}`, {
    headers: {
      "Authorization": `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Failed to validate account: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  if (!data.requestSuccessful || !data.responseBody?.accountName) {
    throw new Error(`Invalid account details: ${data.responseMessage}`);
  }

  return { accountName: data.responseBody.accountName };
};

export const getWalletBalance = async () => {
  const { accessToken, baseUrl } = await getAccessToken();
  const sourceAccountNumber = process.env.MONIEPOINT_WALLET_ACCOUNT || "1234567890";
  
  if (sourceAccountNumber === "1234567890") {
    throw new Error("MONIEPOINT_WALLET_ACCOUNT is not configured in your .env file. Please add your Moniepoint account number to view the wallet balance.");
  }

  const response = await fetch(`${baseUrl}/api/v2/disbursements/wallet-balance?accountNumber=${sourceAccountNumber}`, {
    headers: {
      "Authorization": `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    const errText = await response.text();
    let parsedErr;
    try { parsedErr = JSON.parse(errText); } catch(e) {}
    
    if (parsedErr && parsedErr.responseCode === "99") {
       throw new Error(`The configured MONIEPOINT_WALLET_ACCOUNT (${sourceAccountNumber}) does not belong to your Monnify merchant profile. Please check your .env file.`);
    }
    
    throw new Error(`Failed to get wallet balance: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  if (!data.requestSuccessful) {
    throw new Error(`Failed to get wallet balance: ${data.responseMessage}`);
  }

  return {
    availableBalance: data.responseBody.availableBalance,
    ledgerBalance: data.responseBody.ledgerBalance
  };
};

