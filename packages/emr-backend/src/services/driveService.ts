import { google } from "googleapis";
import stream from "stream";

const getDriveClient = () => {
  if (!process.env.GMAIL_CLIENT_ID || !process.env.GMAIL_CLIENT_SECRET || !process.env.GMAIL_REFRESH_TOKEN) {
    throw new Error("Google Drive integration is not configured. Missing OAuth credentials.");
  }

  const oAuth2Client = new google.auth.OAuth2(
    process.env.GMAIL_CLIENT_ID,
    process.env.GMAIL_CLIENT_SECRET,
    "https://developers.google.com/oauthplayground"
  );

  oAuth2Client.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });

  return google.drive({ version: "v3", auth: oAuth2Client });
};

export const uploadToDrive = async (
  base64Data: string,
  mimeType: string,
  filename: string,
  options: { private?: boolean } = {}
): Promise<string> => {
  const drive = getDriveClient();

  try {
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

    // Anything the app serves itself (patient scans — see downloadFromDrive) can
    // stay private to the hospital's Drive account. Other callers link the raw
    // Drive URL straight into the UI, so they still need the public link.
    const fileId = response.data.id;
    if (fileId && !options.private) {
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

// uploadToDrive returns Drive's webViewLink — an HTML viewer page, not the file
// itself — so anything that needs the actual bytes (the in-app DICOM viewer,
// image thumbnails) has to pull them through the API using this instead.
export const downloadFromDrive = async (fileId: string): Promise<{ buffer: Buffer; mimeType: string }> => {
  const drive = getDriveClient();

  try {
    const meta = await drive.files.get({ fileId, fields: "mimeType" });
    const media = await drive.files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
    return {
      buffer: Buffer.from(media.data as unknown as ArrayBuffer),
      mimeType: meta.data.mimeType || "application/octet-stream",
    };
  } catch (error: any) {
    const detail = error.response?.data?.error?.message || error.message;
    console.error(`[Drive Service] Error downloading file ${fileId}: ${detail}`);
    throw new Error(`Failed to download from Google Drive: ${detail}`);
  }
};
