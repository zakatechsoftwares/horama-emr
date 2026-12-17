import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const providers = ["PAYSTACK", "FLUTTERWAVE", "MONIEPOINT_POS"] as const;
export type MerchantProvider = typeof providers[number];
export function isMerchantProvider(value: unknown): value is MerchantProvider {
  return typeof value === "string" && providers.includes(value as MerchantProvider);
}

// A dedicated 32-byte key; never reuse the auth/JWT secret. Disabled until configured.
export function merchantEncryptionKey(value = process.env.CLOUD_MERCHANT_ENCRYPTION_KEY): Buffer | null {
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) return null;
  return Buffer.from(value, "hex");
}
function aad(hospitalId: string, provider: MerchantProvider) {
  return Buffer.from(`zakatech:merchant:v1:${hospitalId}:${provider}:sandbox`, "utf8");
}
export function encryptMerchantSecret(key: Buffer, hospitalId: string, provider: MerchantProvider, value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(hospitalId, provider));
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}
// Kept for future provider-specific checkout. No route reads or returns the plaintext.
export function decryptMerchantSecret(key: Buffer, hospitalId: string, provider: MerchantProvider, envelope: string) {
  const [version, iv, tag, data, extra] = envelope.split(".");
  if (version !== "v1" || !iv || !tag || !data || extra !== undefined) throw new Error("Invalid credential envelope");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(aad(hospitalId, provider));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export class MerchantConnectionError extends Error {}
function reject(): never { throw new MerchantConnectionError("Sandbox connection could not be verified. Check the test credentials, permissions and reference with your provider."); }
export function validateCredential(provider: MerchantProvider, credential: unknown, reference: unknown): {credential: string; reference: string} {
  if (typeof credential !== "string" || credential.length > 512 || credential.length < 12 || !/^[A-Za-z0-9_\-.]+$/.test(credential)) reject();
  // Paystack uses restricted keys; never collect sk_ master keys, even in staging.
  if (provider === "PAYSTACK" && !credential.startsWith("rk_")) reject();
  // Flutterwave V3 test keys only: never accept a live secret key.
  if (provider === "FLUTTERWAVE" && !credential.startsWith("FLWSECK_TEST-")) reject();
  if (provider === "MONIEPOINT_POS") return { credential, reference: "" };
  if (typeof reference !== "string" || !/^[A-Za-z0-9_.-]{1,128}$/.test(reference)) reject();
  return {credential, reference};
}

// Read-only, fixed provider hosts, redirects forbidden, no PII returned or logged.
// Real collection, settlement, payout, refund and webhook endpoints are intentionally absent.
export async function proveSandboxConnection(provider: MerchantProvider, credential: unknown, ref: unknown, request: typeof fetch = fetch) {
  const {credential: token, reference} = validateCredential(provider, credential, ref);
  const url = provider === "PAYSTACK"
    ? "https://api.paystack.co/transaction/verify/" + encodeURIComponent(reference)
    : provider === "FLUTTERWAVE"
    ? "https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=" + encodeURIComponent(reference)
    : "https://api.pos.moniepoint.com/v1/introspect";
  let payload: any;
  try {
    const response = await request(url, {method: "GET", headers: {Authorization: "Bearer " + token, Accept: "application/json"}, redirect: "error", signal: AbortSignal.timeout(10000)});
    if (!response.ok) reject();
    payload = await response.json();
  } catch { reject(); }
  if (provider === "PAYSTACK") {
    // The reference must previously have been created using the hospital's own TEST dashboard.
    if (payload?.status !== true || payload?.data?.domain !== "test" || payload.data.reference !== reference || payload.data.status !== "success" || payload.data.currency !== "NGN") reject();
  } else if (provider === "FLUTTERWAVE") {
    if (payload?.status !== "success" || payload?.data?.tx_ref !== reference || payload.data.status !== "successful" || payload.data.currency !== "NGN") reject();
  } else {
    const allowed = new Set(["transaction:read", "transaction:push", "webhook:read", "webhook:write", "webhook:delete"]);
    if (payload?.environment !== "SANDBOX" || payload.authMethod !== "API_KEY" || !Array.isArray(payload.scopes) ||
        !payload.scopes.includes("transaction:read") || payload.scopes.some((x: unknown) => typeof x !== "string" || !allowed.has(x)) ||
        !Array.isArray(payload.businesses) || payload.businesses.length !== 1 || !payload.businesses[0]?.id || !payload.businesses[0]?.businessName) reject();
  }
  return { verified: true as const, environment: "SANDBOX" as const };
}
