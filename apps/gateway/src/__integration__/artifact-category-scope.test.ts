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

  // ===========================================================================
  // F065 regression: category-level DENY overrides must block mutating paths.
  //
  // Before the permission-dispatch fix, `PUT /artifacts/:id`, `POST
  // /artifacts/:id/lock`, and `DELETE /artifacts/:id` all branched on
  // `artifact.channelId` only, so a category DENY had no effect on those
  // routes. These cases lock that down.
  // ===========================================================================

  it("blocks PUT /artifacts/:id under category DENY on EDIT_ARTIFACTS (non-author)", async () => {
    // Member creates the artifact, owner attempts the edit — author fallback
    // does not apply because owner is not the author. Owner's server-wide
    // ADMINISTRATOR would normally cover this, but the service is a plain
    // server owner without the admin bypass; `checkCategoryEditArtifacts`
    // with a DENY must block.
    //
    // To avoid ADMINISTRATOR bypass, we have the NON-owner member edit an
    // artifact authored by owner, with EDIT_ARTIFACTS DENIED at category scope.
    await client.login(owner.email, owner.password);
    const created = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      categoryId: categoryA,
      type: "text",
      title: "owned-by-owner",
      content: "original",
    });
    expect(created.status).toBe(201);
    const { value } = (await created.json()) as { value: ArtifactBody };

    // Grant member server-wide VIEW + EDIT so they could edit if no DENY.
    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.VIEW_ARTIFACTS | Permissions.EDIT_ARTIFACTS,
    );
    await computeServerPermissions(member.user.id, testServer.server.id);

    // DENY EDIT_ARTIFACTS on categoryA for @everyone. (We skip a pre-DENY
    // sanity PUT because the save rate-limit bucket is 1/2s per (user,
    // artifact) and the regression assertion is what matters — a category
    // DENY must make the server-level EDIT grant irrelevant.)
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
      deny: Permissions.EDIT_ARTIFACTS,
    });

    client.clearAllCookies();
    await client.login(member.email, member.password);
    const post = await client.put(`/api/v1/artifacts/${value.id}`, {
      content: "should-be-blocked",
    });
    // Regression guard: before the fix this returned 200 because the route
    // dispatched to the server-level check, which still allowed EDIT.
    expect(post.status).toBe(403);
  });

  it("blocks POST /artifacts/:id/lock under category DENY on EDIT_ARTIFACTS (non-author)", async () => {
    // Owner authors the artifact; member (non-author) tries to acquire the
    // edit lock with a category DENY on EDIT.
    await client.login(owner.email, owner.password);
    const created = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      categoryId: categoryA,
      type: "text",
      title: "locked-by-owner",
      content: "x",
    });
    const { value } = (await created.json()) as { value: ArtifactBody };

    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.VIEW_ARTIFACTS | Permissions.EDIT_ARTIFACTS,
    );
    await computeServerPermissions(member.user.id, testServer.server.id);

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
      deny: Permissions.EDIT_ARTIFACTS,
    });

    client.clearAllCookies();
    await client.login(member.email, member.password);
    const lockRes = await client.post(`/api/v1/artifacts/${value.id}/lock`, {});
    // Regression guard: before the fix the lock acquire dispatched server-level
    // and succeeded (200) despite the category DENY.
    expect(lockRes.status).toBe(403);
  });

  it("honors category DENY on MANAGE_ARTIFACTS for DELETE (server-wide MANAGE is not a bypass)", async () => {
    // Third-party member authors the artifact; a separate "manager" has
    // server-level MANAGE_ARTIFACTS but the category DENIES MANAGE. Before the
    // F065 fix the DELETE route always asked the server-scope MANAGE check,
    // so the manager could delete; after the fix the category DENY blocks it
    // and the service's non-author fallthrough returns 403.
    const manager = await createTestUser({
      email: "f065-cat-manager@test.commune.local",
      username: "f065catmanager",
      emailVerified: true,
    });
    await createTestMember({
      userId: manager.user.id,
      serverId: testServer.server.id,
    });

    await grantPermissionToEveryone(
      testServer.server.id,
      Permissions.VIEW_ARTIFACTS |
        Permissions.UPLOAD_ARTIFACTS |
        Permissions.MANAGE_ARTIFACTS,
    );
    await computeServerPermissions(member.user.id, testServer.server.id);
    await computeServerPermissions(manager.user.id, testServer.server.id);

    // Member authors under categoryA.
    await client.login(member.email, member.password);
    const created = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      categoryId: categoryA,
      type: "text",
      title: "authored-by-member",
      content: "x",
    });
    const { value } = (await created.json()) as { value: ArtifactBody };

    // Sanity: before the category DENY, manager can delete a category-scoped
    // artifact via server-wide MANAGE.
    client.clearAllCookies();
    await client.login(manager.email, manager.password);
    const sanity = await client.post("/api/v1/artifacts", {
      serverId: testServer.server.id,
      categoryId: categoryA,
      type: "text",
      title: "sanity",
      content: "y",
    });
    const sanityArt = (await sanity.json()) as { value: ArtifactBody };
    const sanityDel = await client.delete(
      `/api/v1/artifacts/${sanityArt.value.id}`,
    );
    expect(sanityDel.status).toBe(200);

    // DENY MANAGE_ARTIFACTS on categoryA for @everyone.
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
      deny: Permissions.MANAGE_ARTIFACTS,
    });

    // Manager (non-author, non-server-owner) tries to delete the member's
    // artifact. With the category DENY, category-scoped MANAGE is false and
    // the fallthrough blocks. This fails pre-fix (returns 200).
    const del = await client.delete(`/api/v1/artifacts/${value.id}`);
    expect(del.status).toBe(403);
  });

  it("rejects multipart upload with both channelId and categoryId", async () => {
    // F065: the multipart route must honor the same mutual-exclusion contract
    // as the JSON create route. Before the upload-route fix it silently
    // ignored the categoryId field and accepted the ambiguous input.
    await client.login(owner.email, owner.password);

    const form = new FormData();
    form.append(
      "file",
      new File(["hello"], "playbook.md", { type: "text/markdown" }),
    );
    form.append("serverId", testServer.server.id);
    form.append("channelId", testServer.defaultChannel!.id);
    form.append("categoryId", categoryA);

    const res = await fetch(`${SERVER_URL}/api/v1/artifacts/upload`, {
      method: "POST",
      body: form,
      headers: {
        Cookie: client.getCookieHeader(),
        "X-CSRF-Token": client.getCsrfToken() ?? "",
      },
    });
    expect(res.status).toBe(400);
  });

  it("accepts multipart upload with categoryId and persists it", async () => {
    await client.login(owner.email, owner.password);

    const form = new FormData();
    form.append(
      "file",
      new File(["# Play 1"], "playbook.md", { type: "text/markdown" }),
    );
    form.append("serverId", testServer.server.id);
    form.append("categoryId", categoryA);

    const res = await fetch(`${SERVER_URL}/api/v1/artifacts/upload`, {
      method: "POST",
      body: form,
      headers: {
        Cookie: client.getCookieHeader(),
        "X-CSRF-Token": client.getCsrfToken() ?? "",
      },
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as { value: ArtifactBody };
    expect(body.value.categoryId).toBe(categoryA);
    expect(body.value.channelId).toBeNull();
  });
});
