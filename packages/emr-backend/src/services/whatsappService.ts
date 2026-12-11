import prisma from '../lib/prisma';
import FormData from 'form-data';

// Helper to format WhatsApp numbers correctly (Meta API expects country code without + or leading zeros)
export const formatWhatsappNumber = (num: string) => {
  const digits = num.replace(/\D/g, "");

  // Already has Nigerian country code (13 digits: 2348xxxxxxxxx)
  if (digits.startsWith("234") && digits.length === 13) {
    return digits;
  }

  // 11-digit Nigerian number with leading 0 (08xxxxxxxxx -> 2348xxxxxxxxx)
  if (digits.startsWith("0") && digits.length === 11) {
    return "234" + digits.slice(1);
  }

  // 10-digit Nigerian number without leading 0 (8xxxxxxxxx -> 2348xxxxxxxxx)
  if (digits.length === 10 && /^[789]/.test(digits)) {
    return "234" + digits;
  }

  return digits;
};

const getWhatsAppConfig = () => {
  const apiUrl = process.env.WHATSAPP_CLOUD_API_URL || "https://graph.facebook.com/v19.0";
  const token = process.env.WHATSAPP_ACCESS_TOKEN || "mock_whatsapp_token_456";
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID || "mock_phone_id";
  return { apiUrl, token, phoneId };
};

/**
 * Upload base64 media to Meta Graph API and return the media ID.
 */
export const uploadMediaToWhatsApp = async (base64Data: string, mimeType: string, filename: string): Promise<string> => {
  if (process.env.STAGING_MODE === "true") throw new Error("External WhatsApp delivery disabled in staging");
  const { apiUrl, token, phoneId } = getWhatsAppConfig();
  
  // If we're mocking, don't actually upload
  if (token === "mock_whatsapp_token_456" || token === "simulated_token") {
    return `mock_media_id_${Date.now()}`;
  }

  const buffer = Buffer.from(base64Data, "base64");
  
  const form = new FormData();
  form.append('file', buffer, { filename, contentType: mimeType });
  form.append('type', mimeType.split('/')[0] === 'image' ? 'image' : 'document');
  form.append('messaging_product', 'whatsapp');

  const response = await fetch(`${apiUrl}/${phoneId}/media`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      ...form.getHeaders()
    },
    body: form as any
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`WhatsApp Media Upload failed: ${response.statusText} - ${errText}`);
  }

  const data = await response.json() as any;
  return data.id; // The returned Media ID
};

export const sendWhatsappMessage = async (phoneNumber: string, messageBody: string) => {
  if (process.env.STAGING_MODE === "true") throw new Error("External WhatsApp delivery disabled in staging");
  const rawNumber = phoneNumber || "";
  if (!rawNumber) throw new Error("WhatsApp number is not provided");
  
  const whatsappNumber = formatWhatsappNumber(rawNumber);
  const { apiUrl, token, phoneId } = getWhatsAppConfig();

  console.log(`[WhatsApp API] Sending message to ${whatsappNumber} via Meta Graph API`);
  
  const response = await fetch(`${apiUrl}/${phoneId}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: whatsappNumber,
      type: "template",
      template: {
        name: "general_notification",
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: messageBody }
            ]
          }
        ]
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error(`[WhatsApp API] Error (${response.status}): ${errText}`);
    let friendlyError = `WhatsApp send failed (${response.status})`;
    try {
      const errJson = JSON.parse(errText);
      friendlyError = errJson?.error?.message || friendlyError;
    } catch {}
    throw new Error(friendlyError);
  }

  const data = (await response.json()) as any;
  const messageId = data?.messages?.[0]?.id || `msg_${Date.now()}`;
  return { success: true, messageId };
};

export const sendWhatsappDocument = async (phoneNumber: string, base64Pdf: string, fileName: string, caption?: string) => {
  if (process.env.STAGING_MODE === "true") throw new Error("External WhatsApp delivery disabled in staging");
  const rawNumber = phoneNumber || "";
  if (!rawNumber) throw new Error("WhatsApp number is not provided");
  
  const whatsappNumber = formatWhatsappNumber(rawNumber);
  const { apiUrl, token, phoneId } = getWhatsAppConfig();

  console.log(`[WhatsApp API] Uploading document ${fileName} to Meta Graph API`);
  const mediaId = await uploadMediaToWhatsApp(base64Pdf, "application/pdf", fileName);

  console.log(`[WhatsApp API] Sending document ${fileName} (Media ID: ${mediaId}) to ${whatsappNumber}`);
  const response = await fetch(`${apiUrl}/${phoneId}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: whatsappNumber,
      type: "document",
      document: {
        id: mediaId,
        filename: fileName,
        caption: caption || ""
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`WhatsApp API request failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  const messageId = data?.messages?.[0]?.id || `msg_${Date.now()}`;
  return { success: true, messageId };
};

export const sendHmoAuthorizationRequest = async (
  hmoCompanyId: string,
  membershipNo: string,
  patientName: string,
  serviceDescriptions: string[],
  customMessage?: string,
  policyNo?: string | null
) => {
  if (process.env.STAGING_MODE === "true") throw new Error("External WhatsApp delivery disabled in staging");
  const hmo = await prisma.hmoCompany.findUnique({ where: { id: hmoCompanyId } });
  if (!hmo) throw new Error("HMO not found");

  const rawNumber = hmo.whatsappNumber || "";
  if (!rawNumber) throw new Error("HMO WhatsApp number is not configured");
  
  const whatsappNumber = formatWhatsappNumber(rawNumber);
  const { apiUrl, token, phoneId } = getWhatsAppConfig();

  const serviceList = serviceDescriptions.map((s, i) => `${i + 1}. ${s}`).join(", ");
  const policyInfo = policyNo ? ` / Policy: ${policyNo}` : "";
  const finalMessage = customMessage || "Please reply with authorization codes.";

  console.log(`[WhatsApp API] Sending HMO request to ${whatsappNumber}`);
  
  const response = await fetch(`${apiUrl}/${phoneId}/messages`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: whatsappNumber,
      type: "template",
      template: {
        name: "hmo_authorization_request",
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: patientName },
              { type: "text", text: `${membershipNo}${policyInfo}` },
              { type: "text", text: serviceList },
              { type: "text", text: finalMessage }
            ]
          }
        ]
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`WhatsApp API request failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  const messageId = data?.messages?.[0]?.id || `msg_${Date.now()}`;
  return { success: true, messageId };
};

/**
 * Simulate the HMO replying with a raw text message.
 */
export const simulateHmoReply = async (
  _hmoCompanyId: string,
  _membershipNo: string,
  serviceDescriptions: string[]
): Promise<string> => {
  await new Promise(resolve => setTimeout(resolve, 3000 + Math.random() * 3000));

  const lines = serviceDescriptions.map((desc, i) => {
    const isDenied = Math.random() < 0.2;
    if (isDenied) return `${desc}: DENIED (Not covered under this plan)`;
    return `${desc}: AUTH-${Math.floor(Math.random() * 900000) + 100000}`;
  });

  const rawMessage = `Authorization response for member ${_membershipNo}:\n\n` +
    lines.join("\n") +
    `\n\nPlease ensure services are rendered within 48 hours. - ${_hmoCompanyId}`;

  console.log(`[WhatsApp API - SIMULATED] Received raw HMO reply:\n${rawMessage}`);
  return rawMessage;
};
