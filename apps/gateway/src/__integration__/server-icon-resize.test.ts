// Integration test for server-icon resize (F066)
// Verifies that uploadServerIcon shrinks large inputs and preserves alpha.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord } from "@commune/db";
import sharp from "sharp";

const SERVER_URL = "http://localhost:3333";

interface CreateServerResponse {
  id: string;
  iconUrl: string | null;
}

async function makePng(
  size: number,
  opts: { transparent: boolean },
): Promise<Uint8Array> {
  const channels: 3 | 4 = opts.transparent ? 4 : 3;
  const raw = Buffer.alloc(size * size * channels);
  // Fill with a gradient so the encoder can't trivially degenerate it.
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * channels;
      raw.writeUInt8(Math.floor((x * 255) / size), offset);
      raw.writeUInt8(Math.floor((y * 255) / size), offset + 1);
      raw.writeUInt8(128, offset + 2);
      if (opts.transparent) raw.writeUInt8(200, offset + 3);
    }
  }
  const buf = await sharp(raw, {
    raw: { width: size, height: size, channels },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

async function createServerWithIcon(
  client: TestAuthClient,
  name: string,
  iconBytes: Uint8Array,
  iconMime: string,
): Promise<Response> {
  const fd = new FormData();
  fd.append("name", name);
  fd.append(
    "icon",
    new File([new Blob([iconBytes], { type: iconMime })], "icon.png", {
      type: iconMime,
    }),
  );
  return fetch(`${SERVER_URL}/api/v1/servers`, {
    method: "POST",
    body: fd,
    headers: {
      Cookie: client.getCookieHeader(),
      "X-CSRF-Token": client.getCsrfToken() ?? "",
    },
  });
}

describe("Server icon resize (F066)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();
    owner = await createTestUser({
      email: "iconowner@test.commune.local",
      username: "iconowner",
      emailVerified: true,
    });
    await client.login(owner.email, owner.password);
  });

  it("shrinks a large opaque PNG and serves JPEG from the proxy", async () => {
    const bigOpaque = await makePng(3000, { transparent: false });
    expect(bigOpaque.byteLength).toBeGreaterThan(100 * 1024);

    const res = await createServerWithIcon(
      client,
      "Opaque Icon Server",
      bigOpaque,
      "image/png",
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as CreateServerResponse;
    const serverId = body.id;

    const iconRes = await fetch(
      `${SERVER_URL}/api/v1/servers/${serverId}/icon`,
    );
    expect(iconRes.status).toBe(200);
    expect(iconRes.headers.get("content-type")).toBe("image/jpeg");
    const bytes = new Uint8Array(await iconRes.arrayBuffer());
    // Post-resize 512×512 JPEG from a gradient should be under 100 KB.
    expect(bytes.byteLength).toBeLessThan(100 * 1024);
    // And much smaller than the original input.
    expect(bytes.byteLength).toBeLessThan(bigOpaque.byteLength / 4);
  });

  it("preserves alpha for transparent sources by serving PNG", async () => {
    const bigTransparent = await makePng(1500, { transparent: true });

    const res = await createServerWithIcon(
      client,
      "Transparent Icon Server",
      bigTransparent,
      "image/png",
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as CreateServerResponse;
    const serverId = body.id;

    const iconRes = await fetch(
      `${SERVER_URL}/api/v1/servers/${serverId}/icon`,
    );
    expect(iconRes.status).toBe(200);
    expect(iconRes.headers.get("content-type")).toBe("image/png");
    // Resized 512×512 PNG — still should be smaller than the 1500×1500 input.
    const bytes = new Uint8Array(await iconRes.arrayBuffer());
    expect(bytes.byteLength).toBeLessThan(bigTransparent.byteLength);
  });
});
