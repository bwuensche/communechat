// Shared HMAC-SHA256 signature utilities for webhook dispatch and bot reply verification

import { createHmac, timingSafeEqual } from "crypto";

export function computeSignature(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function verifySignature(
  body: string,
  signature: string,
  secret: string,
): boolean {
  const computed = computeSignature(body, secret);
  if (computed.length !== signature.length) return false;
  return timingSafeEqual(Buffer.from(computed), Buffer.from(signature));
}
