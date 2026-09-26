/**
 * One-off: remove "anyone with the link" access from patient-scan files in Google Drive.
 *
 * Until now every upload made its Drive file publicly readable by link. Patient scans
 * are now uploaded private and served through the API (GET /investigations/drive-file/:id),
 * so the scans that were already uploaded should be locked down too.
 *
 * Only scans are touched — never patient documents, operation-note photos or requisition
 * receipts, which still link the raw Drive URL into their screens:
 *   1. every Drive file referenced by an investigation's resultData.images, and
 *   2. every application/dicom file this app created in Drive (this also catches scans that
 *      were unassigned / never attached, which no investigation points at any more).
 *
 * Run from packages/emr-backend. Dry run by default (changes nothing, just reports):
 *   npx ts-node scripts/revoke-public-scan-links.ts
 * Then, once the report looks right:
 *   npx ts-node scripts/revoke-public-scan-links.ts --apply
 *
 * Needs the same values as the deployed backend: DATABASE_URL (the public one, when running
 * from your own PC), GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN.
 */
import dotenv from "dotenv";
import { google } from "googleapis";
import { PrismaClient } from "@prisma/client";

dotenv.config();

const apply = process.argv.includes("--apply");

async function main() {
  const missing = ["DATABASE_URL", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"].filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error(`Missing environment variables: ${missing.join(", ")}`);
    process.exit(1);
  }

  const prisma = new PrismaClient();
  const auth = new google.auth.OAuth2(
    process.env.GMAIL_CLIENT_ID,
    process.env.GMAIL_CLIENT_SECRET,
    "https://developers.google.com/oauthplayground"
  );
  auth.setCredentials({ refresh_token: process.env.GMAIL_REFRESH_TOKEN });
  const drive = google.drive({ version: "v3", auth });

  console.log(apply ? "APPLY mode — public access will be removed.\n" : "DRY RUN — nothing will be changed. Re-run with --apply to change it.\n");

  // file id -> where it was found
  const files = new Map<string, string>();

  // 1) Drive files attached to investigations (extracted in SQL so inline base64 scans,
  //    which can be tens of MB each, never get pulled into memory).
  const attached = await prisma.$queryRaw<{ file_id: string }[]>`
    SELECT DISTINCT substring(img->>'url' from 'drive[.]google[.]com/file/d/([A-Za-z0-9_-]+)') AS file_id
    FROM investigations inv,
         jsonb_array_elements(
           CASE WHEN jsonb_typeof(inv."resultData"->'images') = 'array' THEN inv."resultData"->'images' ELSE '[]'::jsonb END
         ) img
    WHERE img->>'url' LIKE 'https://drive.google.com/%'
  `;
  for (const row of attached) {
    if (row.file_id) files.set(row.file_id, "attached to an investigation");
  }
  console.log(`Drive files attached to investigations: ${attached.filter((r) => r.file_id).length}`);

  // 2) Every DICOM file this app created in Drive.
  let dicomCount = 0;
  let pageToken: string | undefined;
  do {
    const res: any = await drive.files.list({
      q: "mimeType = 'application/dicom' and trashed = false",
      fields: "nextPageToken, files(id, name)",
      pageSize: 100,
      pageToken,
    });
    for (const f of res.data.files || []) {
      dicomCount++;
      if (f.id && !files.has(f.id)) files.set(f.id, `DICOM file "${f.name}"`);
    }
    pageToken = res.data.nextPageToken || undefined;
  } while (pageToken);
  console.log(`DICOM files created by this app in Drive: ${dicomCount}`);
  console.log(`Total distinct scan files to check: ${files.size}\n`);

  let alreadyPrivate = 0;
  let revoked = 0;
  let wouldRevoke = 0;
  let skipped = 0;

  for (const [fileId, source] of files) {
    try {
      const perms: any = await drive.permissions.list({ fileId, fields: "permissions(id, type, role)" });
      const publicPerms = (perms.data.permissions || []).filter((p: any) => p.type === "anyone");

      if (publicPerms.length === 0) {
        alreadyPrivate++;
        continue;
      }

      if (!apply) {
        wouldRevoke++;
        console.log(`[would revoke] ${fileId} — ${source}`);
        continue;
      }

      for (const p of publicPerms) {
        await drive.permissions.delete({ fileId, permissionId: p.id });
      }
      revoked++;
      console.log(`[revoked] ${fileId} — ${source}`);
    } catch (err: any) {
      skipped++;
      const detail = err?.response?.data?.error?.message || err?.message || String(err);
      console.warn(`[skipped] ${fileId} — ${source}: ${detail}`);
    }
  }

  console.log(
    `\nDone. ${apply ? `Revoked public access on ${revoked} file(s).` : `${wouldRevoke} file(s) are public and would be locked down.`}` +
      ` Already private: ${alreadyPrivate}. Skipped (not accessible / error): ${skipped}.`
  );
  if (!apply && wouldRevoke > 0) {
    console.log("Re-run with --apply to lock them down.");
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("Script failed:", err?.message || err);
  process.exit(1);
});
