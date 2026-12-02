import crypto from "crypto";
import prisma from "./prisma";

/**
 * Scan images that can't be stored on Google Drive are kept in the
 * investigation_images table, not inline in Investigation.resultData (a single
 * scan's base64 images once reached 26 MB, and every investigation list that
 * included it ran the server out of memory). The image entry's url becomes
 * "inline-image://<investigationId>/<imageId>".
 */
export const INLINE_IMAGE_PREFIX = "inline-image://";

export const isInlineImageRef = (url: unknown): url is string => typeof url === "string" && url.startsWith(INLINE_IMAGE_PREFIX);
export const contentHash = (dataUri: string) => crypto.createHash("md5").update(dataUri).digest("hex");

/** For a data: URI, stores it and returns the reference url (+ hash); any other url is returned as is. */
export async function externaliseImageUrl(investigationId: string, url: string, mimeType?: string | null): Promise<{ url: string; contentHash?: string }> {
  if (!url.startsWith("data:")) return { url };
  const id = `${investigationId}_${crypto.randomUUID()}`;
  const hash = contentHash(url);
  await prisma.investigationImage.create({ data: { id, investigationId, mimeType: mimeType || null, dataUri: url, contentHash: hash } });
  return { url: `${INLINE_IMAGE_PREFIX}${investigationId}/${id}`, contentHash: hash };
}

/** The real data: URI behind an inline-image reference (or the url itself). */
export async function resolveImageUrl(url: string): Promise<string> {
  if (!isInlineImageRef(url)) return url;
  const id = url.slice(INLINE_IMAGE_PREFIX.length).split("/")[1];
  const row = id ? await prisma.investigationImage.findUnique({ where: { id } }) : null;
  return row?.dataUri ?? url;
}
