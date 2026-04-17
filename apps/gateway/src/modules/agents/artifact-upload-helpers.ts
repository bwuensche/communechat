// F064: pure helpers for POST /api/v1/artifacts/upload. Keep free of
// DB/network so `artifact-upload.test.ts` can exercise them in isolation.

import type { ArtifactType } from "@commune/types";
import {
  MAX_ARTIFACT_UPLOAD_BYTES,
  SUPPORTED_UPLOAD_MIME_TYPES,
  inferArtifactTypeFromMime,
} from "@commune/types";

// Images expand ~33% under base64, so an input that passes this raw-bytes
// check can still produce encoded content that exceeds the inline cap —
// callers must re-verify post-encoding.
export const MAX_UPLOAD_BYTES = MAX_ARTIFACT_UPLOAD_BYTES;

export {
  SUPPORTED_UPLOAD_MIME_TYPES,
  inferArtifactTypeFromMime as inferArtifactType,
};

/**
 * Encode a File's bytes into the string stored in `artifacts.content`.
 * Images become `data:<mime>;base64,...` so the existing `ArtifactViewer`
 * can render them unchanged via `<img src={content}>`; text-like types
 * are stored as raw UTF-8.
 */
export async function encodeFileToContent(
  file: File,
  type: ArtifactType,
): Promise<string> {
  const bytes = Buffer.from(await file.arrayBuffer());

  if (type === "image") {
    const mime = file.type || "image/png";
    return `data:${mime};base64,${bytes.toString("base64")}`;
  }
  return bytes.toString("utf8");
}

export function filenameToTitle(filename: string): string {
  const base = filename.split("/").pop() ?? filename;
  const lastDot = base.lastIndexOf(".");
  if (lastDot <= 0) return base;
  return base.slice(0, lastDot);
}
