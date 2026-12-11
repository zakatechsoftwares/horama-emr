import { getHospitalName, mailDisplayName } from "../lib/hospitalIdentity";
import { google } from "googleapis";

export const sendEmail = async (to: string, subject: string, text: string, html?: string) => {
  if (!to) throw new Error("Email recipient is required");
  
  if (!process.env.GMAIL_USER || !process.env.GMAIL_CLIENT_ID || !process.env.GMAIL_CLIENT_SECRET || !process.env.GMAIL_REFRESH_TOKEN) {
    console.log(`[Email Service MOCK] To: ${to}\nSubject: ${subject}\n\n${text}`);
    return { messageId: "mocked-" + Date.now() };
  }

  try {
    const oAuth2Client = new google.auth.OAuth2(
      process.env.GMAIL_CLIENT_ID,
      process.env.GMAIL_CLIENT_SECRET,
      "https://developers.google.com/oauthplayground"
    );

    oAuth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });

    const gmail = google.gmail({ version: "v1", auth: oAuth2Client });
    const fromAddress = process.env.GMAIL_USER;

    const utf8Subject = `=?utf-8?B?${Buffer.from(subject).toString("base64")}?=`;
    
    // Use HTML if provided, otherwise plain text
    const messageParts = [
      `From: ${mailDisplayName(await getHospitalName())} <${fromAddress}>`,
      `To: ${to}`,
      `Subject: ${utf8Subject}`,
      html ? "Content-Type: text/html; charset=utf-8" : "Content-Type: text/plain; charset=utf-8",
      "MIME-Version: 1.0",
      "",
      html ? html : text
    ];
    const message = messageParts.join("\n");

    // Encode in base64url format
    const encodedMessage = Buffer.from(message)
      .toString("base64")
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");

    const response = await gmail.users.messages.send({
      userId: "me",
      requestBody: {
        raw: encodedMessage,
      },
    });

    console.log(`[Email Service] Sent email to ${to} via Gmail API: ${response.data.id}`);
    return { messageId: response.data.id };
  } catch (error: any) {
    const detail = error.response?.data?.error?.message || error.message;
    console.error(`[Email Service] Error sending email: ${detail}`);
    throw new Error(`Failed to send email: ${detail}`);
  }
};
