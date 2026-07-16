import { google } from "googleapis";
import stream from "stream";

export const uploadToDrive = async (base64Data: string, mimeType: string, filename: string): Promise<string> => {
  if (!process.env.GMAIL_CLIENT_ID || !process.env.GMAIL_CLIENT_SECRET || !process.env.GMAIL_REFRESH_TOKEN) {
    throw new Error("Google Drive integration is not configured. Missing OAuth credentials.");
  }

  try {
    const oAuth2Client = new google.auth.OAuth2(
      process.env.GMAIL_CLIENT_ID,
      process.env.GMAIL_CLIENT_SECRET,
      "https://developers.google.com/oauthplayground"
    );

    oAuth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });

    const drive = google.drive({ version: "v3", auth: oAuth2Client });

    // Remove data URL prefix if present (e.g. data:image/png;base64,...)
    const base64Content = base64Data.replace(/^data:\w+\/\w+;base64,/, "");
    const buffer = Buffer.from(base64Content, "base64");

    const bufferStream = new stream.PassThrough();
    bufferStream.end(buffer);

    const response = await drive.files.create({
      requestBody: {
        name: filename,
        mimeType: mimeType,
      },
      media: {
        mimeType: mimeType,
        body: bufferStream,
      },
      fields: "id, webViewLink",
    });

    const fileId = response.data.id;

    if (fileId) {
      // Allow anyone with the link to view the file
      await drive.permissions.create({
        fileId: fileId,
        requestBody: {
          role: "reader",
          type: "anyone",
        },
      });
    }

    return response.data.webViewLink || "";
  } catch (error: any) {
    const detail = error.response?.data?.error?.message || error.message;
    console.error(`[Drive Service] Error uploading file: ${detail}`);
    throw new Error(`Failed to upload to Google Drive: ${detail}`);
  }
};
