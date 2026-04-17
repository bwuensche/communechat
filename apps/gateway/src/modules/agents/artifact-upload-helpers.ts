// F064: helpers for POST /api/v1/artifacts/upload
//
// Keep pure — no DB, no network. `artifact-upload.test.ts` exercises the
// full route end-to-end; these helpers are unit-testable via import.

import type { ArtifactType } from "@commune/types";
import {
  SUPPORTED_UPLOAD_MIME_TYPES,
  inferArtifactTypeFromMime,
} from "@commune/types";

/**
 * F064: upload size cap. Matches the 5 MB ceiling enforced on inline
 * `artifacts.content`. Images expand ~33% under base64 — an image larger
 * than ~3.75 MB will pass this check but fail the post-encoding check.
 */
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export { SUPPORTED_UPLOAD_MIME_TYPES };

/**
 * Route-layer type inference wrapper. Kept as a thin re-export so
 * service/route code can import one module, while `@commune/types`
 * remains the canonical source for both server and client.
 */
export function inferArtifactType(
  mime: string | null | undefined,
  filename: string,
): ArtifactType | null {
  return inferArtifactTypeFromMime(mime, filename);
}

/**
 * Encode a File's bytes into the string that gets stored in
 * `artifacts.content`.
 *
 *   - Text-like types (markdown / html / json / text) → raw UTF-8 string.
 *   - `image` → `data:<mime>;base64,<payload>` so the existing
 *     `ArtifactViewer` renders it unchanged via `<img src={content}>`.
 *
 * The returned string's `length` is the UTF-8-code-unit count JS exposes;
 * callers must re-verify against `MAX_UPLOAD_BYTES` using
 * `Buffer.byteLength(content, "utf8")` before persisting, since images
 * expand under base64 and an input that passed the raw-bytes check may
 * produce content that exceeds the DB cap.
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

/**
 * Strip a filename's extension for use as a default artifact title.
 * `"notes.md"` → `"notes"`, `"archive.tar.gz"` → `"archive.tar"`,
 * `"README"` → `"README"`.
 */
export function filenameToTitle(filename: string): string {
  const base = filename.split("/").pop() ?? filename;
  const lastDot = base.lastIndexOf(".");
  if (lastDot <= 0) return base;
  return base.slice(0, lastDot);
}
