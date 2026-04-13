// Integration tests for Artifact References in Messages (F058)
// Tests message creation with artifact refs, batch loading, permission checks,
// cross-server validation, and cascade behavior.

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestChannel,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  type UserRecord,
  type ServerRecord,
  type ChannelRecord,
  type RoleRecord,
  roles,
  artifacts,
} from "@commune/db";
import { eq, and } from "drizzle-orm";
import { DEFAULT_PERMISSIONS, Permissions } from "@commune/types";

const SERVER_URL = "http://localhost:3333";

// ---------- Response types ----------

interface ArtifactRefResponse {
  id: string;
  type: string;
  title: string;
  summary: string | null;
  authorId: string;
  createdAt: string;
}

interface MessageResponse {
  id: string;
  channelId: string;
  content: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  attachments: unknown[];
  artifactRefs?: ArtifactRefResponse[];
  createdAt: string;
}

interface CreateMessageResponse {
  message: MessageResponse;
}

interface MessagesListResponse {
  messages: MessageResponse[];
  hasMore: boolean;
}

interface ErrorResponse {
  code: string;
  message: string;
}

// ---------- Helpers ----------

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

async function revokePermissionFromEveryone(
  serverId: string,
  permission: bigint,
): Promise<void> {
  const defaultRole = await testDb.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
  });
  if (!defaultRole) throw new Error("No default role found");

  await testDb
    .update(roles)
    .set({ permissions: defaultRole.permissions & ~permission })
    .where(eq(roles.id, defaultRole.id));
}

/** Create an artifact directly in the DB for testing */
async function createTestArtifact(
  authorId: string,
  serverId: string,
  options: {
    channelId?: string;
    type?: string;
    title?: string;
    summary?: string;
    content?: string;
  } = {},
) {
  const [artifact] = await testDb
    .insert(artifacts)
    .values({
      authorId,
      serverId,
      channelId: options.channelId ?? null,
      type: options.type ?? "markdown",
      title: options.title ?? "Test Artifact",
      summary: options.summary ?? "A test artifact summary",
      content: options.content ?? "# Test Content",
    })
    .returning();
  return artifact!;
}

// ---------- Tests ----------

describe("F058: Artifact References in Messages", () => {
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

    // Create users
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

    // Create server (owner gets Admin role with ADMINISTRATOR)
    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Artifact Refs Test Server",
    });

    // Add regular member
    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });

    // Grant UPLOAD_ARTIFACTS to members so they can create artifacts via API
    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.UPLOAD_ARTIFACTS,
    );
  });

  // ---- Functional: Create message with artifact refs ----

  describe("create message with artifact refs", () => {
    it("should create a message with a single artifact reference", async () => {
      await client.login(owner.email, owner.password);

      const artifact = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "Contract Draft", type: "html", summary: "Legal review" },
      );

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Check out this artifact",
          artifactIds: [artifact.id],
        },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as CreateMessageResponse;
      const msg = data.message;
      expect(msg.artifactRefs).toBeDefined();
      expect(msg.artifactRefs).toHaveLength(1);
      expect(msg.artifactRefs![0]!.id).toBe(artifact.id);
      expect(msg.artifactRefs![0]!.type).toBe("html");
      expect(msg.artifactRefs![0]!.title).toBe("Contract Draft");
      expect(msg.artifactRefs![0]!.summary).toBe("Legal review");
      expect(msg.artifactRefs![0]!.authorId).toBe(owner.user.id);
      expect(msg.artifactRefs![0]!.createdAt).toBeDefined();
    });

    it("should create a message with multiple artifact references in order", async () => {
      await client.login(owner.email, owner.password);

      const artifact1 = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "First Artifact", type: "markdown" },
      );
      const artifact2 = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "Second Artifact", type: "json" },
      );
      const artifact3 = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "Third Artifact", type: "html" },
      );

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Here are three artifacts",
          artifactIds: [artifact1.id, artifact2.id, artifact3.id],
        },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as CreateMessageResponse;
      const msg = data.message;
      expect(msg.artifactRefs).toHaveLength(3);
      // Verify ordering matches the input order
      expect(msg.artifactRefs![0]!.title).toBe("First Artifact");
      expect(msg.artifactRefs![1]!.title).toBe("Second Artifact");
      expect(msg.artifactRefs![2]!.title).toBe("Third Artifact");
    });

    it("should create a message with only artifact refs (no text content)", async () => {
      await client.login(owner.email, owner.password);

      const artifact = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
      );

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "",
          artifactIds: [artifact.id],
        },
      );

      expect(response.status).toBe(201);
      const data = (await response.json()) as CreateMessageResponse;
      expect(data.message.artifactRefs).toHaveLength(1);
    });

    it("should reject when more than 10 artifact refs are provided", async () => {
      await client.login(owner.email, owner.password);

      // Create 11 artifacts
      const artifactIds: string[] = [];
      for (let i = 0; i < 11; i++) {
        const a = await createTestArtifact(
          owner.user.id,
          testServer.server.id,
          { title: `Artifact ${i}` },
        );
        artifactIds.push(a.id);
      }

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Too many artifacts",
          artifactIds,
        },
      );

      expect(response.status).toBe(400);
    });

    it("should return 400 for non-existent artifact ID", async () => {
      await client.login(owner.email, owner.password);

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Bad artifact ref",
          artifactIds: ["00000000-0000-0000-0000-000000000000"],
        },
      );

      expect(response.status).toBe(400);
    });

    it("should return 400 for invalid UUID format in artifactIds", async () => {
      await client.login(owner.email, owner.password);

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Invalid UUID",
          artifactIds: ["not-a-uuid"],
        },
      );

      expect(response.status).toBe(400);
    });
  });

  // ---- Integration: Fetch messages with artifact refs ----

  describe("fetch messages with artifact refs", () => {
    it("should include artifact refs when fetching messages", async () => {
      await client.login(owner.email, owner.password);

      const artifact = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "Fetched Artifact" },
      );

      const channelId = testServer.defaultChannel!.id;
      // Create message with artifact ref
      await client.post(`/api/v1/channels/${channelId}/messages`, {
        content: "Message with ref",
        artifactIds: [artifact.id],
      });

      // Fetch messages
      const fetchResponse = await client.get(
        `/api/v1/channels/${channelId}/messages`,
      );

      expect(fetchResponse.status).toBe(200);
      const data = (await fetchResponse.json()) as MessagesListResponse;
      expect(data.messages).toHaveLength(1);
      expect(data.messages[0]!.artifactRefs).toBeDefined();
      expect(data.messages[0]!.artifactRefs).toHaveLength(1);
      expect(data.messages[0]!.artifactRefs![0]!.title).toBe(
        "Fetched Artifact",
      );
    });

    it("should batch-load artifact refs for multiple messages", async () => {
      await client.login(owner.email, owner.password);

      const artifact1 = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "Artifact A" },
      );
      const artifact2 = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "Artifact B" },
      );

      const channelId = testServer.defaultChannel!.id;
      // Create two messages with different artifact refs
      await client.post(`/api/v1/channels/${channelId}/messages`, {
        content: "First message",
        artifactIds: [artifact1.id],
      });
      await client.post(`/api/v1/channels/${channelId}/messages`, {
        content: "Second message",
        artifactIds: [artifact2.id],
      });

      // Fetch all messages
      const fetchResponse = await client.get(
        `/api/v1/channels/${channelId}/messages`,
      );

      expect(fetchResponse.status).toBe(200);
      const data = (await fetchResponse.json()) as MessagesListResponse;
      expect(data.messages).toHaveLength(2);
      // Both should have their artifact refs loaded
      const allRefs = data.messages.flatMap((m) => m.artifactRefs ?? []);
      expect(allRefs).toHaveLength(2);
      const titles = allRefs.map((r) => r.title).sort();
      expect(titles).toEqual(["Artifact A", "Artifact B"]);
    });

    it("should return messages without artifactRefs when message has none", async () => {
      await client.login(owner.email, owner.password);

      const channelId = testServer.defaultChannel!.id;
      await client.post(`/api/v1/channels/${channelId}/messages`, {
        content: "No artifacts",
      });

      const fetchResponse = await client.get(
        `/api/v1/channels/${channelId}/messages`,
      );

      expect(fetchResponse.status).toBe(200);
      const data = (await fetchResponse.json()) as MessagesListResponse;
      expect(data.messages).toHaveLength(1);
      // artifactRefs should be undefined or empty for messages without refs
      expect(data.messages[0]!.artifactRefs).toBeUndefined();
    });
  });

  // ---- Integration: Cascade behavior ----

  describe("cascade behavior", () => {
    it("should remove artifact refs when the artifact is deleted", async () => {
      await client.login(owner.email, owner.password);

      const artifact = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
        { title: "Will Be Deleted" },
      );

      const channelId = testServer.defaultChannel!.id;
      await client.post(`/api/v1/channels/${channelId}/messages`, {
        content: "Referencing artifact",
        artifactIds: [artifact.id],
      });

      // Delete the artifact
      const deleteResponse = await client.delete(
        `/api/v1/artifacts/${artifact.id}`,
      );
      expect(deleteResponse.status).toBe(200);

      // Fetch messages — artifact ref should be gone
      const fetchResponse = await client.get(
        `/api/v1/channels/${channelId}/messages`,
      );

      expect(fetchResponse.status).toBe(200);
      const data = (await fetchResponse.json()) as MessagesListResponse;
      expect(data.messages).toHaveLength(1);
      // Artifact ref cascaded away
      expect(data.messages[0]!.artifactRefs ?? []).toHaveLength(0);
    });
  });

  // ---- Security ----

  describe("security", () => {
    it("should reject unauthenticated request with artifactIds", async () => {
      client.clearAllCookies();

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Unauthenticated",
          artifactIds: ["00000000-0000-0000-0000-000000000000"],
        },
      );

      expect(response.status).toBe(401);
    });

    it("should reject non-member attaching artifacts", async () => {
      await client.login(nonMember.email, nonMember.password);

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Non-member",
          artifactIds: ["00000000-0000-0000-0000-000000000000"],
        },
      );

      expect(response.status).toBe(403);
    });

    it("should reject cross-server artifact reference", async () => {
      // Create a second server with an artifact
      const otherServer = await createTestServer({
        ownerId: owner.user.id,
        name: "Other Server",
      });
      const otherArtifact = await createTestArtifact(
        owner.user.id,
        otherServer.server.id,
        { title: "Cross-Server Artifact" },
      );

      await client.login(owner.email, owner.password);

      // Try to reference artifact from other server
      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "Cross-server ref",
          artifactIds: [otherArtifact.id],
        },
      );

      expect(response.status).toBe(400);
    });

    it("should reject when user lacks VIEW_ARTIFACTS permission", async () => {
      // Revoke VIEW_ARTIFACTS from @everyone
      await revokePermissionFromEveryone(
        testServer.server.id,
        Permissions.VIEW_ARTIFACTS,
      );

      const artifact = await createTestArtifact(
        owner.user.id,
        testServer.server.id,
      );

      await client.login(member.email, member.password);

      const channelId = testServer.defaultChannel!.id;
      const response = await client.post(
        `/api/v1/channels/${channelId}/messages`,
        {
          content: "No view permission",
          artifactIds: [artifact.id],
        },
      );

      expect(response.status).toBe(403);
    });
  });

  // ---- Performance ----

  describe("performance", () => {
    it("should efficiently load artifact refs for many messages", async () => {
      await client.login(owner.email, owner.password);

      const channelId = testServer.defaultChannel!.id;

      // Create 5 artifacts
      const artifactList = [];
      for (let i = 0; i < 5; i++) {
        const a = await createTestArtifact(
          owner.user.id,
          testServer.server.id,
          { title: `Perf Artifact ${i}` },
        );
        artifactList.push(a);
      }

      // Create 10 messages, each with 1-2 artifact refs
      for (let i = 0; i < 10; i++) {
        const refs = [artifactList[i % 5]!.id];
        if (i % 3 === 0) {
          refs.push(artifactList[(i + 1) % 5]!.id);
        }
        await client.post(`/api/v1/channels/${channelId}/messages`, {
          content: `Message ${i}`,
          artifactIds: refs,
        });
      }

      // Fetch all messages — should batch-load artifact refs
      const fetchResponse = await client.get(
        `/api/v1/channels/${channelId}/messages?limit=50`,
      );

      expect(fetchResponse.status).toBe(200);
      const data = (await fetchResponse.json()) as MessagesListResponse;
      expect(data.messages).toHaveLength(10);

      // Every message should have its artifact refs loaded
      for (const msg of data.messages) {
        expect(msg.artifactRefs).toBeDefined();
        expect(msg.artifactRefs!.length).toBeGreaterThanOrEqual(1);
      }
    });
  });
});
