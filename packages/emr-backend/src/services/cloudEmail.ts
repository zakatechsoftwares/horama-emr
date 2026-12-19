// Zakatech EMR Cloud email: sent through Resend with the platform sender (owner decision), never the
// Enterprise Gmail helper. Throws unless delivery is accepted, and never logs the message body.
import { createHash } from "node:crypto";

export function cloudEmailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY && !!process.env.CLOUD_INVITE_FROM;
}

export async function sendCloudEmail(to: string, subject: string, text: string, idempotencySeed: string): Promise<{ messageId: string }> {
  const key = process.env.RESEND_API_KEY, from = process.env.CLOUD_INVITE_FROM;
  if (!key || !from) throw new Error("Cloud email provider not configured");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "Idempotency-Key": "cloud-" + createHash("sha256").update(idempotencySeed).digest("hex"),
    },
    body: JSON.stringify({ from, to: [to], subject, text }),
  });
  if (!response.ok) throw new Error(`Email provider refused the message (${response.status})`);
  const body = await response.json().catch(() => null) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !body.id) throw new Error("Email delivery not confirmed");
  return { messageId: body.id };
}
