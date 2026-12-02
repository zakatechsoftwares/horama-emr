"use client";

import React, { useEffect, useState } from "react";
import { fetchScanBuffer, getDriveFileId, isInlineImageRef } from "@/lib/driveFile";

type ScanImageProps = React.ImgHTMLAttributes<HTMLImageElement> & { src: string; mimeType?: string };

// Drop-in <img> for stored scan/attachment images: Drive-hosted ones can't be
// used as an <img src> directly (their URL is an HTML viewer page), and images kept
// in the database ("inline-image://…") are only loaded when shown — both are
// fetched through the API and shown from a blob URL; everything else renders as-is.
export function ScanImage({ src, mimeType, ...rest }: ScanImageProps) {
  const isDrive = !!getDriveFileId(src) || isInlineImageRef(src);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isDrive) return;
    let cancelled = false;
    let objectUrl: string | null = null;

    fetchScanBuffer(src)
      .then((buffer) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(new Blob([buffer], { type: mimeType || "image/png" }));
        setBlobUrl(objectUrl);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, isDrive, mimeType]);

  if (!isDrive) return <img src={src} {...rest} />;
  return <img src={blobUrl ?? undefined} {...rest} />;
}
