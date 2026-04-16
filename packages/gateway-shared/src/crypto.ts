import { createHash } from "crypto";

/** SHA-256 hash a string and return the hex digest. */
export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}
