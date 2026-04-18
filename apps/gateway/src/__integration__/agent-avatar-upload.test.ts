// Integration tests for F066: Agent Avatar Upload
// Validates multipart upload → resize → S3 proxy serving,
// plus auth (owner vs MANAGE_AGENTS vs neither) and payload limits.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  roles,
  servers,
  type UserRecord,
  type ServerRecord,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions } from "@commune/types";

const SERVER_URL = "http://localhost:3333";

// Smallest valid PNG (1×1, opaque). 67 bytes decoded.
const TINY_PNG_BYTES = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

interface AgentProfileResponse {
  agent: {
    id: string;
    username: string;
    avatarUrl: string | null;
  };
  token: { token: string };
}

interface AvatarUploadResponse {
  data: {
    agent: {
      id: string;
      avatarUrl: string | null;
    };
  };
}

interface ErrorResponse {
  code: string;
  message: string;
}

async function enableAgents(serverId: string): Promise<void> {
  await testDb
    .update(servers)
    .set({ agentsEnabled: true, maxAgentsPerUser: 5 })
    .where(eq(servers.id, serverId));
}

async function grantPermissionToEveryone(
  serverId: string,
  permission: bigint,
): Promise<void> {
  const defaultRole = await testDb.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
  });
  if (!defaultRole) throw new Error("No default role found");
  await testDb
    .update(roles)
    .set({ permissions: defaultRole.permissions | permission })
    .where(eq(roles.id, defaultRole.id));
}

function makeImageFile(name: string, bytes: Uint8Array, mime: string): File {
  const blob = new Blob([bytes], { type: mime });
  return new File([blob], name, { type: mime });
}

async function postAvatar(
  client: TestAuthClient,
  serverId: string,
  agentId: string,
  file: File,
): Promise<Response> {
  const fd = new FormData();
  fd.append("avatar", file);
  return fetch(
    `${SERVER_URL}/api/v1/servers/${serverId}/agents/${agentId}/avatar`,
    {
      method: "POST",
      body: fd,
      headers: {
        Cookie: client.getCookieHeader(),
        "X-CSRF-Token": client.getCsrfToken() ?? "",
      },
    },
  );
}

async function deleteAvatar(
  client: TestAuthClient,
  serverId: string,
  agentId: string,
): Promise<Response> {
  return fetch(
    `${SERVER_URL}/api/v1/servers/${serverId}/agents/${agentId}/avatar`,
    {
      method: "DELETE",
      headers: {
        Cookie: client.getCookieHeader(),
        "X-CSRF-Token": client.getCsrfToken() ?? "",
      },
    },
  );
}

describe("Agent avatar upload (F066)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord };
  let agentId: string;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    owner = await createTestUser({
      email: "avowner@test.commune.local",
      username: "avowner",
      emailVerified: true,
    });
    member = await createTestUser({
      email: "avmember@test.commune.local",
      username: "avmember",
      emailVerified: true,
    });
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Agent Avatar Test Server",
    });
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
    await enableAgents(testServer.server.id);

    // Create an agent owned by `owner`.
    await client.login(owner.email, owner.password);
    const createRes = await client.post(
      `/api/v1/servers/${testServer.server.id}/agents`,
      {
        username: "pixel-bot",
        displayName: "Pixel Bot",
        ownerId: owner.user.id,
      },
    );
    expect(createRes.status).toBe(201);
    const { agent } = (await createRes.json()) as AgentProfileResponse;
    agentId = agent.id;
    client.clearAllCookies();
  });

  it("lets the owner upload an avatar and sets actors.avatarUrl", async () => {
    await client.login(owner.email, owner.password);

    const res = await postAvatar(
      client,
      testServer.server.id,
      agentId,
      makeImageFile("avatar.png", TINY_PNG_BYTES, "image/png"),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as AvatarUploadResponse;
    expect(body.data.agent.avatarUrl).toBe(`/api/v1/avatars/${agentId}`);

    // Proxy should serve the object back.
    const proxyRes = await fetch(`${SERVER_URL}/api/v1/avatars/${agentId}`);
    expect(proxyRes.status).toBe(200);
    const contentType = proxyRes.headers.get("content-type") ?? "";
    expect(
      contentType.startsWith("image/jpeg") ||
        contentType.startsWith("image/png"),
    ).toBe(true);
  });

  it("forbids a non-owner member without MANAGE_AGENTS", async () => {
    await client.login(member.email, member.password);

    const res = await postAvatar(
      client,
      testServer.server.id,
      agentId,
      makeImageFile("avatar.png", TINY_PNG_BYTES, "image/png"),
    );

    expect(res.status).toBe(403);
  });

  it("allows a member with MANAGE_AGENTS to upload", async () => {
    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.MANAGE_AGENTS,
    );
    await client.login(member.email, member.password);

    const res = await postAvatar(
      client,
      testServer.server.id,
      agentId,
      makeImageFile("avatar.png", TINY_PNG_BYTES, "image/png"),
    );

    expect(res.status).toBe(200);
  });

  it("rejects files larger than 15MB with FILE_TOO_LARGE", async () => {
    await client.login(owner.email, owner.password);

    // 16 MB of zeroes. sharp won't even be reached — validateActorImage rejects first.
    const big = new Uint8Array(16 * 1024 * 1024);
    const res = await postAvatar(
      client,
      testServer.server.id,
      agentId,
      makeImageFile("huge.png", big, "image/png"),
    );

    expect([400, 413]).toContain(res.status);
    const body = (await res.json()) as ErrorResponse;
    expect(["FILE_TOO_LARGE", "PAYLOAD_TOO_LARGE"]).toContain(body.code);
  });

  it("rejects disallowed MIME types with INVALID_TYPE", async () => {
    await client.login(owner.email, owner.password);

    const fd = new FormData();
    fd.append(
      "avatar",
      makeImageFile(
        "notes.txt",
        new TextEncoder().encode("plain"),
        "text/plain",
      ),
    );
    const res = await fetch(
      `${SERVER_URL}/api/v1/servers/${testServer.server.id}/agents/${agentId}/avatar`,
      {
        method: "POST",
        body: fd,
        headers: {
          Cookie: client.getCookieHeader(),
          "X-CSRF-Token": client.getCsrfToken() ?? "",
        },
      },
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as ErrorResponse;
    expect(body.code).toBe("INVALID_TYPE");
  });

  it("returns INVALID_IMAGE when MIME is allowed but the bytes aren't an image", async () => {
    await client.login(owner.email, owner.password);

    const res = await postAvatar(
      client,
      testServer.server.id,
      agentId,
      makeImageFile(
        "corrupt.png",
        new TextEncoder().encode("not actually a png"),
        "image/png",
      ),
    );

    expect(res.status).toBe(400);
    const body = (await res.json()) as ErrorResponse;
    expect(body.code).toBe("INVALID_IMAGE");
  });

  it("clears the avatar on DELETE by owner", async () => {
    await client.login(owner.email, owner.password);

    await postAvatar(
      client,
      testServer.server.id,
      agentId,
      makeImageFile("avatar.png", TINY_PNG_BYTES, "image/png"),
    );

    const res = await deleteAvatar(client, testServer.server.id, agentId);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { agent: { avatarUrl: string | null } };
    };
    expect(body.data.agent.avatarUrl).toBeNull();
  });

  it("forbids a non-owner from deleting via DELETE", async () => {
    await client.login(member.email, member.password);

    const res = await deleteAvatar(client, testServer.server.id, agentId);
    expect(res.status).toBe(403);
  });
});
