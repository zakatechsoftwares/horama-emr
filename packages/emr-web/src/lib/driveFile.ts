import { api } from "@/lib/api";

const DRIVE_URL_ID = /drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:[^#]*&)?id=)([\w-]+)/;

export function getDriveFileId(url?: string | null): string | null {
  const match = url ? url.match(DRIVE_URL_ID) : null;
  return match ? match[1] : null;
}

// Stored scan URLs are Drive viewer-page links (HTML, no CORS headers), so the
// real bytes come through our authenticated API. data: URLs (the fallback when a
// Drive upload fails) and any other URL are read directly.
export async function fetchScanBuffer(url: string): Promise<ArrayBuffer> {
  if (url.startsWith("data:")) {
    const binary = atob(url.split(",")[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  const driveId = getDriveFileId(url);
  if (driveId) {
    const res = await api.get(`/investigations/drive-file/${driveId}`, { responseType: "arraybuffer" });
    return res.data;
  }

  const res = await fetch(url);
  return res.arrayBuffer();
}
