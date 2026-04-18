// F065: Integration tests — artifacts can be scoped to a category

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  createTestCategory,
  truncateAllTables,
  testDb,
  computeServerPermissions,
  type TestAuthClient,
} from "@commune/test-utils";
import {
  categoryPermissionOverrides,
  roles,
  type UserRecord,
  type ServerRecord,
  type ChannelRecord,
  type RoleRecord,
} from "@commune/db";
import { and, eq } from "drizzle-orm";
import { Permissions } from "@commune/types";

const SERVER_URL = "http://localhost:3333";

interface ArtifactBody {
  id: string;
  serverId: string;
  channelId: string | null;
  categoryId: string | null;
  title: string;
}

interface ListBody {
  artifacts: ArtifactBody[];
  hasMore: boolean;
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

describe("F065: artifacts — category scope", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
    defaultRole?: RoleRecord;
  };
  let categoryA: string;
  let categoryB: string;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    owner = await createTestUser({
      email: "f065-cat-owner@test.commune.local",
      username: "f065catowner",
      emailVerified: true,
    });
    member = await createTestUser({
      email: "f065-cat-member@test.commune.local",
      username: "f065catmember",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "F065 Category Artifacts",
    });

    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });

    categoryA = (
      await createTestCategory({
        serverId: testServer.server.id,
        name: "Engineering",
      })
    ).id;
    categoryB = (
      await createTestCategory({
        serverId: testServer.server.id,
        name: "Legal",
      })
    ).id;
  });

  it("creates an artifact with categoryId and returns it on read", async () => {
    await client.login(owner.email, owner.password);

    const res = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      categoryId: categoryA,
      type: "markdown",
      title: "Engineering Playbook",
      content: "# Play 1",
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as { value: ArtifactBody };
    expect(body.value.categoryId).toBe(categoryA);
    expect(body.value.channelId).toBeNull();

    const fetched = await client.get(`/api/v1/artifacts/${body.value.id}`);
    expect(fetched.status).toBe(200);
    const fetchedBody = (await fetched.json()) as { value: ArtifactBody };
    expect(fetchedBody.value.categoryId).toBe(categoryA);
  });

  it("rejects artifacts that set both channelId and categoryId", async () => {
    await client.login(owner.email, owner.password);

    const res = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      channelId: testServer.defaultChannel!.id,
      categoryId: categoryA,
      type: "text",
      title: "ambiguous",
      content: "x",
    });

    expect(res.status).toBe(400);
  });

  it("filters list by categoryId", async () => {
    await client.login(owner.email, owner.password);

    // Seed one artifact per category + one server-wide
    for (const cat of [categoryA, categoryB]) {
      const res = await client.post("/api/v1/artifacts", {
        serverId: testServer.server.id,
        categoryId: cat,
        type: "text",
        title: `art-${cat}`,
        content: "x",
      });
      expect(res.status).toBe(201);
    }
    const serverWide = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      type: "text",
      title: "server-wide",
      content: "x",
    });
    expect(serverWide.status).toBe(201);

    const res = await client.get(
      `/api/v1/artifacts?serverId=${testServer.server.id}&categoryId=${categoryA}`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { value: ListBody };
    expect(body.value.artifacts).toHaveLength(1);
    expect(body.value.artifacts[0]!.categoryId).toBe(categoryA);
  });

  it("respects a category-level DENY override for VIEW_ARTIFACTS", async () => {
    // Seed artifact in categoryA as owner.
    await client.login(owner.email, owner.password);
    const created = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      categoryId: categoryA,
      type: "text",
      title: "hidden",
      content: "x",
    });
    expect(created.status).toBe(201);
    const createdBody = (await created.json()) as { value: ArtifactBody };

    // Grant VIEW_ARTIFACTS to @everyone server-wide.
    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.VIEW_ARTIFACTS,
    );
    await computeServerPermissions(member.user.id, testServer.server.id);

    // Confirm member can see it first.
    client.clearAllCookies();
    await client.login(member.email, member.password);
    const pre = await client.get(`/api/v1/artifacts/${createdBody.value.id}`);
    expect(pre.status).toBe(200);

    // Deny VIEW_ARTIFACTS on categoryA for @everyone role.
    const defaultRole = await testDb.query.roles.findFirst({
      where: and(
        eq(roles.serverId, testServer.server.id),
        eq(roles.isDefault, true),
      ),
    });
    await testDb.insert(categoryPermissionOverrides).values({
      categoryId: categoryA,
      roleId: defaultRole!.id,
      allow: 0n,
      deny: Permissions.VIEW_ARTIFACTS,
    });

    const post = await client.get(`/api/v1/artifacts/${createdBody.value.id}`);
    expect(post.status).toBe(403);
  });
});
