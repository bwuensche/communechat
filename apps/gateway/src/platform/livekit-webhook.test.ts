// LiveKit webhook verification — algorithm-confusion regression tests (CRYPTO-001)

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { SignJWT } from "jose";
import { verifyLiveKitWebhook } from "./livekit-webhook";

const SECRET = "test-livekit-secret-for-webhook-verification";

async function sha256Base64(data: string): Promise<string> {
  const buf = new TextEncoder().encode(data);
  const digest = await crypto.subtle.digest("SHA-256", buf);
  const arr = new Uint8Array(digest);
  let binary = "";
  for (let i = 0; i < arr.length; i++) {
    // eslint-disable-next-line security/detect-object-injection -- numeric loop index into fixed-size Uint8Array
    binary += String.fromCharCode(arr[i]!);
  }
  return btoa(binary);
}

function base64url(bytes: Uint8Array | string): string {
  const buf =
    typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  for (let i = 0; i < buf.length; i++) {
    // eslint-disable-next-line security/detect-object-injection -- numeric loop index into fixed-size Uint8Array
    binary += String.fromCharCode(buf[i]!);
  }
  return btoa(binary)
    .replace(/=+$/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

describe("verifyLiveKitWebhook — algorithm pinning (CRYPTO-001)", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.LIVEKIT_API_SECRET = SECRET;
    // ensure the production guard runs the verifier (not the dev passthrough)
    process.env.NODE_ENV = "production";
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("accepts a valid HS256 token with matching body hash (positive control)", async () => {
    const body = JSON.stringify({ event: "room_started", room: { name: "x" } });
    const sha = await sha256Base64(body);

    const token = await new SignJWT({ sha256: sha })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(SECRET));

    const result = await verifyLiveKitWebhook(`Bearer ${token}`, body);
    expect(result.ok).toBe(true);
  });

  it("rejects an alg:none token even when body hash matches", async () => {
    const body = JSON.stringify({ event: "room_started", room: { name: "x" } });
    const sha = await sha256Base64(body);

    const header = base64url(JSON.stringify({ alg: "none", typ: "JWT" }));
    const payload = base64url(
      JSON.stringify({
        sha256: sha,
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
    );
    // alg:none has an empty signature segment
    const token = `${header}.${payload}.`;

    const result = await verifyLiveKitWebhook(`Bearer ${token}`, body);
    expect(result.ok).toBe(false);
  });

  it("rejects an HS384 token even when signed with the correct secret", async () => {
    const body = JSON.stringify({ event: "room_started", room: { name: "x" } });
    const sha = await sha256Base64(body);

    const token = await new SignJWT({ sha256: sha })
      .setProtectedHeader({ alg: "HS384" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(SECRET));

    const result = await verifyLiveKitWebhook(`Bearer ${token}`, body);
    expect(result.ok).toBe(false);
  });

  it("rejects an HS256 token whose body hash does not match (defense-in-depth still works)", async () => {
    const body = JSON.stringify({ event: "room_started", room: { name: "x" } });

    const token = await new SignJWT({ sha256: "deadbeef-not-a-real-hash" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(SECRET));

    const result = await verifyLiveKitWebhook(`Bearer ${token}`, body);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Body hash mismatch");
  });
});
