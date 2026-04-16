// LiveKit Webhook Verification
// Verifies webhook signatures using JWT and SHA-256 body hash

import { timingSafeEqual } from "crypto";
import { jwtVerify, type JWTPayload } from "jose";
import type { LiveKitWebhookEvent } from "../modules/voice/webhook-types";
import { getLogger } from "@commune/utils/logger";

const log = getLogger(["commune", "gateway", "livekit"]);

interface LiveKitJWTPayload extends JWTPayload {
  sha256?: string;
  video?: {
    room?: string;
    roomJoin?: boolean;
    canPublish?: boolean;
    canSubscribe?: boolean;
  };
}

export interface WebhookVerifyResult {
  ok: boolean;
  event?: LiveKitWebhookEvent;
  error?: string;
}

function getLiveKitApiSecret(): Uint8Array | null {
  const secret = process.env.LIVEKIT_API_SECRET;

  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      log.error(
        "LIVEKIT_API_SECRET environment variable must be set in production",
      );
      return null;
    }
    log.warn(
      "LIVEKIT_API_SECRET not set. Webhook verification will be skipped in development.",
    );
    return null;
  }

  return new TextEncoder().encode(secret);
}

/**
 * Compute SHA-256 hash of a string and return as base64
 */
async function sha256Base64(data: string): Promise<string> {
  const encoder = new TextEncoder();
  const dataBuffer = encoder.encode(data);
  const hashBuffer = await crypto.subtle.digest("SHA-256", dataBuffer);
  const hashArray = new Uint8Array(hashBuffer);

  // Convert to base64
  let binary = "";
  for (let i = 0; i < hashArray.length; i++) {
    // eslint-disable-next-line security/detect-object-injection -- Uint8Array index access; i is a numeric loop counter bounded by hashArray.length
    binary += String.fromCharCode(hashArray[i]!);
  }
  return btoa(binary);
}

/**
 * Constant-time string comparison to prevent timing attacks.
 * Wraps Node.js/Bun's built-in crypto.timingSafeEqual.
 */
function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * Verify a LiveKit webhook request
 *
 * @param authHeader - Authorization header value (format: "Bearer <JWT>")
 * @param body - Raw request body as string
 * @returns Verification result with parsed event or error
 */
export async function verifyLiveKitWebhook(
  authHeader: string | null,
  body: string,
): Promise<WebhookVerifyResult> {
  const secret = getLiveKitApiSecret();

  // In development without secret, skip verification but still parse the body
  if (!secret) {
    if (process.env.NODE_ENV !== "production") {
      try {
        const event = JSON.parse(body) as LiveKitWebhookEvent;
        return { ok: true, event };
      } catch {
        return { ok: false, error: "Invalid JSON body" };
      }
    }
    return { ok: false, error: "LiveKit API secret not configured" };
  }

  // Extract JWT from Authorization header
  if (!authHeader) {
    return { ok: false, error: "Missing Authorization header" };
  }

  const parts = authHeader.split(" ");
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== "bearer") {
    return { ok: false, error: "Invalid Authorization header format" };
  }

  const token = parts[1];
  if (!token) {
    return { ok: false, error: "Missing token in Authorization header" };
  }

  try {
    // Verify JWT signature.
    // Pin to HS256 — the only algorithm LiveKit's server-sdk signs with.
    // Without this, an attacker who can reach this endpoint could forge a
    // webhook event with a different HMAC variant (HS384/HS512) and have it
    // accepted, since HMAC verification only requires knowledge of the key
    // and shared HMAC primitive.
    const { payload } = await jwtVerify(token, secret, {
      algorithms: ["HS256"],
    });
    const livekitPayload = payload as LiveKitJWTPayload;

    // Check sha256 claim exists
    if (!livekitPayload.sha256) {
      return { ok: false, error: "JWT missing sha256 claim" };
    }

    // Compute body hash
    const computedHash = await sha256Base64(body);

    // Compare hashes using constant-time comparison
    if (!timingSafeEqualStr(livekitPayload.sha256, computedHash)) {
      return { ok: false, error: "Body hash mismatch" };
    }

    // Parse event from body
    const event = JSON.parse(body) as LiveKitWebhookEvent;

    return { ok: true, event };
  } catch (error) {
    if (error instanceof Error) {
      if (error.name === "JWTExpired") {
        return { ok: false, error: "JWT expired" };
      }
      if (error.name === "JWSSignatureVerificationFailed") {
        return { ok: false, error: "Invalid JWT signature" };
      }
      return { ok: false, error: `JWT verification failed: ${error.message}` };
    }
    return { ok: false, error: "Unknown verification error" };
  }
}
