import prisma from '../lib/prisma';

// Helper to format WhatsApp numbers correctly (Evolution API expects digits only with country code, e.g. 2348033333333)
export const formatWhatsappNumber = (num: string) => {
  const digits = num.replace(/\D/g, "");

  // Already has Nigerian country code (13 digits: 2348xxxxxxxxx)
  if (digits.startsWith("234") && digits.length === 13) {
    return digits;
  }

  // 11-digit Nigerian number with leading 0 (08xxxxxxxxx → 2348xxxxxxxxx)
  if (digits.startsWith("0") && digits.length === 11) {
    return "234" + digits.slice(1);
  }

  // 10-digit Nigerian number without leading 0 (8xxxxxxxxx → 2348xxxxxxxxx)
  if (digits.length === 10 && /^[789]/.test(digits)) {
    return "234" + digits;
  }

  // Return digits as-is if already international or unrecognised format
  return digits;
};

export const sendWhatsappMessage = async (phoneNumber: string, messageBody: string) => {
  const rawNumber = phoneNumber || "";
  if (!rawNumber) throw new Error("WhatsApp number is not provided");
  
  const whatsappNumber = formatWhatsappNumber(rawNumber);
  
  const apiUrl = process.env.EVOLUTION_API_URL || "http://127.0.0.1:8080";
  const apiKey = process.env.EVOLUTION_API_KEY || "emr-evolution-secret-key";
  const instanceName = process.env.EVOLUTION_INSTANCE_NAME || "emr-whatsapp";

  console.log(`[Evolution API] Sending message to ${whatsappNumber} via Instance: ${instanceName}`);
  const response = await fetch(`${apiUrl}/message/sendText/${instanceName}`, {
    method: "POST",
    headers: {
      "apikey": apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      number: whatsappNumber,
      text: messageBody,
      options: {
        delay: 1200,
        presence: "composing",
        linkPreview: false
      }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error(`[Evolution API] Error (${response.status}): ${errText}`);

    // Parse Evolution API error for a user-friendly message
    let friendlyError = `WhatsApp send failed (${response.status})`;
    try {
      const errJson = JSON.parse(errText);
      const messages: any[] = errJson?.response?.message || [];
      const notFound = messages.filter((m: any) => m.exists === false);
      if (notFound.length > 0) {
        const nums = notFound.map((m: any) => m.number || m.jid?.split("@")[0]).join(", ");
        friendlyError = `The phone number ${nums} is not registered on WhatsApp. Please update the patient's phone number and try again.`;
      } else if (errJson?.message) {
        friendlyError = errJson.message;
      } else if (errJson?.error) {
        friendlyError = errJson.error;
      }
    } catch {
      // not JSON — use status text
      friendlyError = `WhatsApp send failed: ${response.statusText}`;
    }

    throw new Error(friendlyError);
  }

  const data = (await response.json()) as any;
  const messageId = data?.key?.id || `msg_${Date.now()}`;

  return { success: true, messageId };
};

export const sendWhatsappDocument = async (phoneNumber: string, base64Pdf: string, fileName: string, caption?: string) => {
  const rawNumber = phoneNumber || "";
  if (!rawNumber) throw new Error("WhatsApp number is not provided");
  
  const whatsappNumber = formatWhatsappNumber(rawNumber);
  
  const apiUrl = process.env.EVOLUTION_API_URL || "http://127.0.0.1:8080";
  const apiKey = process.env.EVOLUTION_API_KEY || "emr-evolution-secret-key";
  const instanceName = process.env.EVOLUTION_INSTANCE_NAME || "emr-whatsapp";

  console.log(`[Evolution API] Sending document ${fileName} to ${whatsappNumber} via Instance: ${instanceName}`);
  
  // Format: Base64 data string must not contain the "data:application/pdf;base64," prefix for Evolution API, 
  // or it must contain the mimetype natively depending on Evolution API version.
  // Generally, Evolution API expects pure base64 for 'media' field if mediatype is document.
  
  const response = await fetch(`${apiUrl}/message/sendMedia/${instanceName}`, {
    method: "POST",
    headers: {
      "apikey": apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      number: whatsappNumber,
      mediatype: "document",
      mimetype: "application/pdf",
      fileName: fileName,
      caption: caption || "",
      media: base64Pdf
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Evolution API request failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  const messageId = data?.key?.id || `msg_${Date.now()}`;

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
  const hmo = await prisma.hmoCompany.findUnique({ where: { id: hmoCompanyId } });
  if (!hmo) throw new Error("HMO not found");

  const rawNumber = hmo.whatsappNumber || "";
  if (!rawNumber) {
    throw new Error("HMO WhatsApp number is not configured");
  }
  const whatsappNumber = formatWhatsappNumber(rawNumber);
  
  const apiUrl = process.env.EVOLUTION_API_URL || "http://127.0.0.1:8080";
  const apiKey = process.env.EVOLUTION_API_KEY || "emr-evolution-secret-key";
  const instanceName = process.env.EVOLUTION_INSTANCE_NAME || "emr-whatsapp";

  // Render text content for message
  const serviceList = serviceDescriptions.map((s, i) => `  ${i + 1}. ${s}`).join("\n");
  const policyInfo = policyNo ? ` / Policy: ${policyNo}` : "";
  const messageBody = customMessage || (
    `Hello ${hmo.name}, we are requesting authorization for:\n` +
    `Patient: ${patientName} (ID: ${membershipNo}${policyInfo})\n\n` +
    `Services requested:\n${serviceList}\n\n` +
    `Please reply with an authorization code for each service, or indicate if any are denied.`
  );

  console.log(`[Evolution API] Sending message to ${whatsappNumber} via Instance: ${instanceName}`);
  const response = await fetch(`${apiUrl}/message/sendText/${instanceName}`, {
    method: "POST",
    headers: {
      "apikey": apiKey,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      number: whatsappNumber,
      text: messageBody,
      options: {
        delay: 1200,
        presence: "composing",
        linkPreview: false
      }
    }),
    signal: AbortSignal.timeout(105000)
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Evolution API request failed: ${response.statusText} - ${errText}`);
  }

  const data = (await response.json()) as any;
  const messageId = data?.key?.id || `msg_${Date.now()}`;

  return { success: true, messageId };
};

/**
 * Simulate the HMO replying with a raw text message.
 * In production, this would be a real webhook from WhatsApp/Twilio.
 */
export const simulateHmoReply = async (
  _hmoCompanyId: string,
  _membershipNo: string,
  serviceDescriptions: string[]
): Promise<string> => {
  // Wait 3-6 seconds to simulate network/HMO processing delay
  await new Promise(resolve => setTimeout(resolve, 3000 + Math.random() * 3000));

  const lines = serviceDescriptions.map((desc, i) => {
    const isDenied = Math.random() < 0.2;
    if (isDenied) {
      return `${desc}: DENIED (Not covered under this plan)`;
    }
    const code = `AUTH-${Math.floor(Math.random() * 900000) + 100000}`;
    return `${desc}: ${code}`;
  });

  const rawMessage =
    `Authorization response for member ${_membershipNo}:\n\n` +
    lines.join("\n") +
    `\n\nPlease ensure services are rendered within 48 hours. - ${_hmoCompanyId}`;

  console.log(`[WhatsApp API - SIMULATED] Received raw HMO reply:\n${rawMessage}`);
  return rawMessage;
};
