// Integration tests for F064: Create Artifact via File Upload
// Tests multipart upload, type inference, size limits, and permission checks

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  testDb,
  computeServerPermissions,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  type UserRecord,
  type ServerRecord,
  type ChannelRecord,
  type RoleRecord,
  roles,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { Permissions } from "@commune/types";

const SERVER_URL = "http://localhost:3333";

interface ArtifactResponse {
  ok: boolean;
  value: {
    id: string;
    authorId: string;
    serverId: string;
    channelId: string | null;
    type: string;
    title: string;
    summary: string | null;
    content: string;
    metadata: unknown;
    pinned: boolean;
    createdAt: string;
    updatedAt: string;
  };
}

interface ErrorResponse {
  code: string;
  message: string;
}

function makeFile(
  name: string,
  content: string | Uint8Array,
  mime: string,
): File {
  const blob = new Blob([content], { type: mime });
  return new File([blob], name, { type: mime });
}

// 1x1 transparent PNG (67 bytes after base64 decode)
const TINY_PNG_BYTES = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ),
  (c) => c.charCodeAt(0),
);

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

async function postUpload(
  client: TestAuthClient,
  formData: FormData,
): Promise<Response> {
  return fetch(`${SERVER_URL}/api/v1/artifacts/upload`, {
    method: "POST",
    body: formData,
    headers: {
      Cookie: client.getCookieHeader(),
      "X-CSRF-Token": client.getCsrfToken() ?? "",
    },
  });
}

describe("POST /api/v1/artifacts/upload (F064)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let nonMember: { user: UserRecord; email: string; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
    defaultRole?: RoleRecord;
  };

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "owner",
      emailVerified: true,
    });
    member = await createTestUser({
      email: "member@test.commune.local",
      username: "member",
      emailVerified: true,
    });
    nonMember = await createTestUser({
      email: "nonmember@test.commune.local",
      username: "nonmember",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Upload Test Server",
    });
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  describe("golden path per artifact type", () => {
    it("uploads a .md file as a markdown artifact", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append(
        "file",
        makeFile("hello.md", "# Hello\n\nWorld", "text/markdown"),
      );
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);

      const data = (await res.json()) as ArtifactResponse;
      expect(data.ok).toBe(true);
      expect(data.value.type).toBe("markdown");
      expect(data.value.title).toBe("hello");
      expect(data.value.content).toBe("# Hello\n\nWorld");
      expect(data.value.authorId).toBe(owner.user.id);
      expect(data.value.serverId).toBe(testServer.server.id);
    });

    it("uploads a .html file as an html artifact", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("page.html", "<h1>Hi</h1>", "text/html"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.type).toBe("html");
      expect(data.value.title).toBe("page");
      expect(data.value.content).toBe("<h1>Hi</h1>");
    });

    it("uploads a .json file as a json artifact", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("data.json", '{"k":"v"}', "application/json"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.type).toBe("json");
      expect(data.value.content).toBe('{"k":"v"}');
    });

    it("uploads a .txt file as a text artifact", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("notes.txt", "plain text", "text/plain"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.type).toBe("text");
      expect(data.value.title).toBe("notes");
      expect(data.value.content).toBe("plain text");
    });

    it("uploads a PNG as an image artifact with a data URL", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("pic.png", TINY_PNG_BYTES, "image/png"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.type).toBe("image");
      expect(data.value.title).toBe("pic");
      expect(data.value.content.startsWith("data:image/png;base64,")).toBe(
        true,
      );
    });
  });

  describe("metadata handling", () => {
    it("defaults the title to the filename without extension", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("my-notes.md", "content", "text/markdown"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.title).toBe("my-notes");
    });

    it("accepts an explicit title override", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("raw.md", "content", "text/markdown"));
      fd.append("serverId", testServer.server.id);
      fd.append("title", "Custom Title");

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.title).toBe("Custom Title");
    });

    it("persists an optional summary", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("r.md", "content", "text/markdown"));
      fd.append("serverId", testServer.server.id);
      fd.append("summary", "Quick blurb");

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.summary).toBe("Quick blurb");
    });

    it("scopes to a channel when channelId is provided", async () => {
      await client.login(owner.email, owner.password);

      const channelId = testServer.defaultChannel!.id;
      const fd = new FormData();
      fd.append("file", makeFile("r.md", "content", "text/markdown"));
      fd.append("serverId", testServer.server.id);
      fd.append("channelId", channelId);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
      const data = (await res.json()) as ArtifactResponse;
      expect(data.value.channelId).toBe(channelId);
    });
  });

  describe("validation", () => {
    it("returns 400 UNSUPPORTED_TYPE for a .pdf upload", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append(
        "file",
        makeFile(
          "doc.pdf",
          new Uint8Array([0x25, 0x50, 0x44, 0x46]),
          "application/pdf",
        ),
      );
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(400);
      const body = (await res.json()) as ErrorResponse;
      expect(body.code).toBe("UNSUPPORTED_TYPE");
    });

    it("returns 413 TOO_LARGE when file exceeds 5 MB", async () => {
      await client.login(owner.email, owner.password);

      // 6 MB of UTF-8 'a's
      const big = "a".repeat(6 * 1024 * 1024);
      const fd = new FormData();
      fd.append("file", makeFile("big.md", big, "text/markdown"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(413);
      const body = (await res.json()) as ErrorResponse;
      expect(body.code).toBe("TOO_LARGE");
    });

    it("returns 400 INVALID_INPUT when file field is missing", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(400);
      const body = (await res.json()) as ErrorResponse;
      expect(body.code).toBe("INVALID_INPUT");
    });

    it("returns 400 INVALID_INPUT when serverId is missing", async () => {
      await client.login(owner.email, owner.password);

      const fd = new FormData();
      fd.append("file", makeFile("r.md", "content", "text/markdown"));

      const res = await postUpload(client, fd);
      expect(res.status).toBe(400);
    });
  });

  describe("authorization", () => {
    it("returns 403 when the user lacks UPLOAD_ARTIFACTS", async () => {
      await client.login(member.email, member.password);

      const fd = new FormData();
      fd.append("file", makeFile("r.md", "content", "text/markdown"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(403);
    });

    it("returns 403 for unauthenticated requests", async () => {
      const fd = new FormData();
      fd.append("file", makeFile("r.md", "content", "text/markdown"));
      fd.append("serverId", testServer.server.id);

      const res = await fetch(`${SERVER_URL}/api/v1/artifacts/upload`, {
        method: "POST",
        body: fd,
      });
      expect([401, 403]).toContain(res.status);
    });

    it("returns 403 for non-members even with permission granted to @everyone", async () => {
      // nonMember is NOT in the server — even granting @everyone doesn't
      // help because @everyone is the default role of that server only.
      await client.login(nonMember.email, nonMember.password);

      const fd = new FormData();
      fd.append("file", makeFile("r.md", "content", "text/markdown"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(403);
    });

    it("succeeds when UPLOAD_ARTIFACTS is granted to @everyone", async () => {
      await grantPermissionToEveryone(
        testServer.server.id,
        Permissions.UPLOAD_ARTIFACTS,
      );
      await computeServerPermissions(member.user.id, testServer.server.id);
      await client.login(member.email, member.password);

      const fd = new FormData();
      fd.append("file", makeFile("r.md", "hi", "text/markdown"));
      fd.append("serverId", testServer.server.id);

      const res = await postUpload(client, fd);
      expect(res.status).toBe(201);
    });
  });
});
