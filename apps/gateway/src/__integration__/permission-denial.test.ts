// Integration tests for Permission Denial (members lacking required bits/scopes)
//
// Complements `non-member-access.test.ts` (non-member → all server endpoints blocked)
// by covering the case where the caller IS a server member but the operation still
// fails for one of three reasons:
//
//   1. The caller's roles do not carry the required server-level permission bit.
//   2. The caller's channel-effective permissions are stripped by a deny override.
//   3. The caller authenticates with an API token whose scopes do not cover the route.
//
// Every assertion covers both human actors (`actorType: "human"`) and agent actors
// (`actorType: "agent"`) to prove agents hit the same enforcement path.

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
  memberRoles,
  channelPermissionOverrides,
} from "@commune/db";
import { and, eq } from "drizzle-orm";
import { Permissions } from "@commune/types";
import { recomputePermissionProjectionsForServer } from "../platform/permissions-projection";

const SERVER_URL = "http://localhost:3333";

// ---------- Response types ----------

interface TokenCreateResponse {
  ok: true;
  value: {
    token: string;
    id: string;
    name: string;
    prefix: string;
    scopes: string[];
    createdAt: string;
    expiresAt: string | null;
  };
}

interface MessageCreateResponse {
  message: { id: string };
}

interface ArtifactResponse {
  ok: true;
  value: {
    id: string;
    authorId: string;
    serverId: string;
    channelId: string | null;
    type: string;
  };
}

// ---------- Helpers ----------

/** Endpoints may return 403 or 404 depending on whether they leak existence. */
function expectDenied(status: number): void {
  expect([403, 404]).toContain(status);
}

/** Create an API token via REST for the logged-in client. Returns the raw "cmc_..." string. */
async function createApiToken(
  client: TestAuthClient,
  name: string,
  scopes: string[],
): Promise<string> {
  const resp = await client.post("/api/v1/tokens", { name, scopes });
  expect(resp.status).toBe(201);
  const body = (await resp.json()) as TokenCreateResponse;
  expect(body.value.token).toMatch(/^cmc_/);
  return body.value.token;
}

/** Raw fetch helper for Bearer-token-authenticated calls (no cookie jar). */
async function bearerFetch(
  method: string,
  path: string,
  token: string,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${SERVER_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** Fetch the default "@everyone" role for a server. */
async function getDefaultRole(serverId: string): Promise<RoleRecord> {
  const role = await testDb.query.roles.findFirst({
    where: and(eq(roles.serverId, serverId), eq(roles.isDefault, true)),
  });
  if (!role) throw new Error(`No default role found for server ${serverId}`);
  return role;
}

/** Add a `deny` mask on a channel for the @everyone role. */
async function denyChannelPermissionsForEveryone(
  serverId: string,
  channelId: string,
  deny: bigint,
): Promise<void> {
  const defaultRole = await getDefaultRole(serverId);
  await testDb.insert(channelPermissionOverrides).values({
    channelId,
    roleId: defaultRole.id,
    allow: 0n,
    deny,
  });
  // Refresh both projections so getChannelPermissions doesn't fail-closed.
  // Pass testDb explicitly — the projection helper's default `db` client reads
  // DATABASE_URL which isn't set under vitest, so it would hit the wrong DB.
  await recomputePermissionProjectionsForServer(serverId, testDb);
}

/** Create a non-default role with the given permission bits and assign it to `userId`. */
async function grantViaExtraRole(
  serverId: string,
  userId: string,
  permissions: bigint,
  roleName = "Extra",
): Promise<string> {
  const [role] = await testDb
    .insert(roles)
    .values({
      serverId,
      name: roleName,
      isDefault: false,
      position: 2,
      permissions,
    })
    .returning();
  if (!role) throw new Error("Failed to create extra role");
  await testDb.insert(memberRoles).values({
    userId,
    serverId,
    roleId: role.id,
  });
  await recomputePermissionProjectionsForServer(serverId, testDb);
  return role.id;
}

// ---------- Main suite ----------

describe("Permission Denial Matrix", () => {
  // Actor types we run most denial checks against. Each entry bootstraps a user
  // via `createTestUser({ actorType })` and has them join the test server with
  // only the @everyone default role.
  const ACTOR_KINDS = [
    { label: "human member", actorType: "human" },
    { label: "agent member", actorType: "agent" },
  ] as const;

  let ownerClient: TestAuthClient;
  let actorClient: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let testServer: {
    server: ServerRecord;
    defaultChannel?: ChannelRecord;
  };
  let serverId: string;
  let generalChannelId: string;
  let privateChannelId: string;
  let privateChannelName: string;
  let ownerMessageId: string;
  let ownerArtifactId: string;

  beforeAll(() => {
    ownerClient = createTestAuthClient(SERVER_URL);
    actorClient = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    ownerClient.clearAllCookies();
    actorClient.clearAllCookies();

    // Owner user (full admin via createTestServer's Admin role)
    owner = await createTestUser({
      email: "owner@test.commune.local",
      username: "permowner",
      emailVerified: true,
    });

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Permission Test Server",
    });
    serverId = testServer.server.id;
    generalChannelId = testServer.defaultChannel!.id;

    const privateChannel = await createTestChannel({
      serverId,
      name: "private",
      type: "text",
    });
    privateChannelId = privateChannel.id;
    privateChannelName = privateChannel.name;

    await ownerClient.login(owner.email, owner.password);

    // Seed a message owned by `owner` in #general so member/agent have something
    // to try to edit/delete/react to.
    const msgResp = await ownerClient.post(
      `/api/v1/channels/${generalChannelId}/messages`,
      { content: "Hello from the owner" },
    );
    expect(msgResp.status).toBe(201);
    ownerMessageId = ((await msgResp.json()) as MessageCreateResponse).message
      .id;

    // Owner creates a server-wide artifact (no channelId) in #general for
    // artifact-permission tests. Owner has UPLOAD/EDIT via Admin role.
    const artResp = await ownerClient.post("/api/v1/artifacts", {
      serverId,
      type: "text",
      title: "Owner's artifact",
      content: "original body",
    });
    expect(artResp.status).toBe(201);
    ownerArtifactId = ((await artResp.json()) as ArtifactResponse).value.id;
  });

  // =========================================================================
  // 1. Member (human + agent) lacks server-level MANAGE_* bits
  // =========================================================================
  describe.each(ACTOR_KINDS)(
    "$label without MANAGE_* bits",
    ({ actorType }) => {
      let actor: { user: UserRecord; email: string; password: string };
      let otherRoleId: string;

      beforeEach(async () => {
        actor = await createTestUser({
          email: `actor-${actorType}-mgmt@test.commune.local`,
          username: `actor_${actorType}_mgmt`,
          emailVerified: true,
          actorType,
        });
        await createTestMember({
          userId: actor.user.id,
          serverId,
        });
        await actorClient.login(actor.email, actor.password);

        // Create a role owned by the owner that the actor will try to mutate.
        const [role] = await testDb
          .insert(roles)
          .values({
            serverId,
            name: "Target Role",
            isDefault: false,
            position: 3,
            permissions: 0n,
          })
          .returning();
        otherRoleId = role!.id;
      });

      it("cannot PATCH server (MANAGE_SERVER)", async () => {
        const resp = await actorClient.patch(`/api/v1/servers/${serverId}`, {
          name: "Hacked",
        });
        expect(resp.status).not.toBe(200);
        expect(resp.status).toBeGreaterThanOrEqual(400);
      });

      it("cannot DELETE server (MANAGE_SERVER)", async () => {
        const resp = await actorClient.delete(`/api/v1/servers/${serverId}`);
        expectDenied(resp.status);
      });

      // Note: POST /servers/:id/invites only requires server membership
      // (any member can invite), not MANAGE_SERVER — so no denial test here.

      it("cannot create a channel (MANAGE_CHANNELS)", async () => {
        const resp = await actorClient.post(
          `/api/v1/servers/${serverId}/channels`,
          { name: "hacked", type: "text" },
        );
        expectDenied(resp.status);
      });

      it("cannot PATCH a channel (MANAGE_CHANNELS)", async () => {
        const resp = await actorClient.patch(
          `/api/v1/channels/${generalChannelId}`,
          { topic: "hacked topic" },
        );
        expectDenied(resp.status);
      });

      it("cannot DELETE a channel (MANAGE_CHANNELS)", async () => {
        const resp = await actorClient.delete(
          `/api/v1/channels/${generalChannelId}`,
        );
        expectDenied(resp.status);
      });

      it("cannot create a role (MANAGE_ROLES)", async () => {
        const resp = await actorClient.post(
          `/api/v1/servers/${serverId}/roles`,
          { name: "Hacker", permissions: "0" },
        );
        expectDenied(resp.status);
      });

      it("cannot PATCH a role (MANAGE_ROLES)", async () => {
        const resp = await actorClient.patch(
          `/api/v1/servers/${serverId}/roles/${otherRoleId}`,
          { name: "Owned" },
        );
        expectDenied(resp.status);
      });

      it("cannot DELETE a role (MANAGE_ROLES)", async () => {
        const resp = await actorClient.delete(
          `/api/v1/servers/${serverId}/roles/${otherRoleId}`,
        );
        expectDenied(resp.status);
      });

      it("cannot assign a role to another member (MANAGE_ROLES)", async () => {
        const resp = await actorClient.put(
          `/api/v1/servers/${serverId}/members/${owner.user.id}/roles/${otherRoleId}`,
        );
        expectDenied(resp.status);
      });

      it("cannot edit another user's message (MANAGE_MESSAGES)", async () => {
        const resp = await actorClient.patch(
          `/api/v1/messages/${ownerMessageId}`,
          { content: "edited by non-author" },
        );
        expectDenied(resp.status);
      });

      it("cannot delete another user's message (MANAGE_MESSAGES)", async () => {
        const resp = await actorClient.delete(
          `/api/v1/messages/${ownerMessageId}`,
        );
        expectDenied(resp.status);
      });
    },
  );

  // =========================================================================
  // 2. Channel-scoped denial via a deny override
  // =========================================================================
  describe.each(ACTOR_KINDS)(
    "$label blocked by channel deny override on #private",
    ({ actorType }) => {
      let actor: { user: UserRecord; email: string; password: string };

      beforeEach(async () => {
        actor = await createTestUser({
          email: `actor-${actorType}-chan@test.commune.local`,
          username: `actor_${actorType}_chan`,
          emailVerified: true,
          actorType,
        });
        await createTestMember({
          userId: actor.user.id,
          serverId,
        });
        await actorClient.login(actor.email, actor.password);

        // Deny VIEW_CHANNELS + SEND_MESSAGES on #private for @everyone, then
        // refresh projections so getChannelPermissions can see the override.
        await denyChannelPermissionsForEveryone(
          serverId,
          privateChannelId,
          Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
        );
      });

      // Note: GET /channels/:id only checks server membership, not VIEW_CHANNELS —
      // channel metadata (name/topic) is considered visible to any server member.
      // Channel *content* endpoints below are the real gatekeepers.

      it("cannot list messages", async () => {
        const resp = await actorClient.get(
          `/api/v1/channels/${privateChannelId}/messages`,
        );
        expectDenied(resp.status);
      });

      it("cannot post a message", async () => {
        const resp = await actorClient.post(
          `/api/v1/channels/${privateChannelId}/messages`,
          { content: "should be blocked" },
        );
        expectDenied(resp.status);
      });

      it("cannot list threads", async () => {
        const resp = await actorClient.get(
          `/api/v1/channels/${privateChannelId}/threads`,
        );
        expectDenied(resp.status);
      });

      it("can still access sibling #general channel (sanity)", async () => {
        const resp = await actorClient.get(
          `/api/v1/channels/${generalChannelId}/messages`,
        );
        expect(resp.status).toBe(200);
      });
    },
  );

  // =========================================================================
  // 3. Artifact permission denial (non-author, missing UPLOAD/EDIT_ARTIFACTS)
  // =========================================================================
  describe.each(ACTOR_KINDS)(
    "$label without UPLOAD/EDIT_ARTIFACTS",
    ({ actorType }) => {
      let actor: { user: UserRecord; email: string; password: string };

      beforeEach(async () => {
        actor = await createTestUser({
          email: `actor-${actorType}-art@test.commune.local`,
          username: `actor_${actorType}_art`,
          emailVerified: true,
          actorType,
        });
        await createTestMember({
          userId: actor.user.id,
          serverId,
        });
        await actorClient.login(actor.email, actor.password);
      });

      it("cannot create a server-wide artifact (no UPLOAD_ARTIFACTS)", async () => {
        const resp = await actorClient.post("/api/v1/artifacts", {
          serverId,
          type: "text",
          title: "Unauthorized",
          content: "body",
        });
        expectDenied(resp.status);
      });

      it("cannot create a channel-scoped artifact (no UPLOAD_ARTIFACTS)", async () => {
        const resp = await actorClient.post("/api/v1/artifacts", {
          serverId,
          channelId: generalChannelId,
          type: "text",
          title: "Unauthorized",
          content: "body",
        });
        expectDenied(resp.status);
      });

      it("cannot PUT another user's artifact (no EDIT_ARTIFACTS, not author)", async () => {
        const resp = await actorClient.put(
          `/api/v1/artifacts/${ownerArtifactId}`,
          { content: "hijacked" },
        );
        expectDenied(resp.status);
      });

      it("cannot DELETE another user's artifact (no UPLOAD_ARTIFACTS, not author)", async () => {
        const resp = await actorClient.delete(
          `/api/v1/artifacts/${ownerArtifactId}`,
        );
        expectDenied(resp.status);
      });

      it("cannot acquire edit lock on another user's artifact", async () => {
        const resp = await actorClient.post(
          `/api/v1/artifacts/${ownerArtifactId}/lock`,
          {},
        );
        expectDenied(resp.status);
      });

      it("can still GET the artifact (VIEW_ARTIFACTS is in default role) — sanity", async () => {
        const resp = await actorClient.get(
          `/api/v1/artifacts/${ownerArtifactId}`,
        );
        expect(resp.status).toBe(200);
      });
    },
  );

  // =========================================================================
  // 4. API token scope enforcement
  //    tokenUser has ADMINISTRATOR on the server (role-wise fully allowed) but
  //    authenticates via a cmc_* API token with a narrow scope set. requireScope
  //    middleware must reject endpoints outside that scope set.
  // =========================================================================
  describe("API token scope enforcement", () => {
    let tokenUser: { user: UserRecord; email: string; password: string };
    let tokenUserClient: TestAuthClient;
    let narrowToken: string; // only "agent:status" — no channel/agent management
    let channelsToken: string; // "channels:manage" only — no "agents:manage"

    beforeEach(async () => {
      tokenUserClient = createTestAuthClient(SERVER_URL);
      tokenUserClient.clearAllCookies();

      tokenUser = await createTestUser({
        email: "tokenuser@test.commune.local",
        username: "tokenuser",
        emailVerified: true,
      });

      // Give tokenUser ADMINISTRATOR on this server so role-based permission
      // checks all pass; only the scope check can fail.
      await createTestMember({
        userId: tokenUser.user.id,
        serverId,
      });
      await grantViaExtraRole(
        serverId,
        tokenUser.user.id,
        Permissions.ADMINISTRATOR,
        "AdminGrant",
      );

      await tokenUserClient.login(tokenUser.email, tokenUser.password);
      narrowToken = await createApiToken(tokenUserClient, "narrow", [
        "agent:status",
      ]);
      channelsToken = await createApiToken(tokenUserClient, "channels", [
        "channels:manage",
      ]);
    });

    it("narrow-scope token cannot create a channel (missing channels:manage)", async () => {
      const resp = await bearerFetch(
        "POST",
        `/api/v1/servers/${serverId}/channels`,
        narrowToken,
        { name: "bearer-denied", type: "text" },
      );
      expect(resp.status).toBe(403);
      const body = (await resp.json()) as { code?: string };
      expect(body.code).toBe("INSUFFICIENT_SCOPE");
    });

    it("narrow-scope token cannot PATCH a channel (missing channels:manage)", async () => {
      const resp = await bearerFetch(
        "PATCH",
        `/api/v1/channels/${generalChannelId}`,
        narrowToken,
        { topic: "bearer denied" },
      );
      expect(resp.status).toBe(403);
      const body = (await resp.json()) as { code?: string };
      expect(body.code).toBe("INSUFFICIENT_SCOPE");
    });

    it("narrow-scope token cannot DELETE a channel (missing channels:manage)", async () => {
      const resp = await bearerFetch(
        "DELETE",
        `/api/v1/channels/${generalChannelId}`,
        narrowToken,
      );
      expect(resp.status).toBe(403);
      const body = (await resp.json()) as { code?: string };
      expect(body.code).toBe("INSUFFICIENT_SCOPE");
    });

    it("narrow-scope token cannot create an agent (missing agents:manage)", async () => {
      const resp = await bearerFetch(
        "POST",
        `/api/v1/servers/${serverId}/agents`,
        narrowToken,
        {
          username: "bot1",
          ownerId: tokenUser.user.id,
        },
      );
      expect(resp.status).toBe(403);
      const body = (await resp.json()) as { code?: string };
      expect(body.code).toBe("INSUFFICIENT_SCOPE");
    });

    it("channels-scope token CAN create a channel but still cannot create agents", async () => {
      const okResp = await bearerFetch(
        "POST",
        `/api/v1/servers/${serverId}/channels`,
        channelsToken,
        { name: "with-scope", type: "text" },
      );
      expect(okResp.status).toBe(201);

      const deniedResp = await bearerFetch(
        "POST",
        `/api/v1/servers/${serverId}/agents`,
        channelsToken,
        { username: "bot2", ownerId: tokenUser.user.id },
      );
      expect(deniedResp.status).toBe(403);
      const body = (await deniedResp.json()) as { code?: string };
      expect(body.code).toBe("INSUFFICIENT_SCOPE");
    });
  });

  // =========================================================================
  // 5. Sanity: properly-permissioned callers succeed on the same endpoints.
  //    If these fail, the denial tests above might be masking a setup bug.
  // =========================================================================
  describe("Sanity: permitted callers succeed", () => {
    it("owner (Admin role) can create a channel", async () => {
      const resp = await ownerClient.post(
        `/api/v1/servers/${serverId}/channels`,
        { name: "owner-channel", type: "text" },
      );
      expect(resp.status).toBe(201);
    });

    it("owner can PATCH their own artifact", async () => {
      const resp = await ownerClient.put(
        `/api/v1/artifacts/${ownerArtifactId}`,
        { content: "owner edit" },
      );
      expect(resp.status).toBe(200);
    });

    it("member granted MANAGE_CHANNELS can create a channel", async () => {
      const granted = await createTestUser({
        email: "granted-human@test.commune.local",
        username: "grantedhuman",
        emailVerified: true,
      });
      await createTestMember({ userId: granted.user.id, serverId });
      await grantViaExtraRole(
        serverId,
        granted.user.id,
        Permissions.MANAGE_CHANNELS,
        "ChannelManager",
      );

      const client = createTestAuthClient(SERVER_URL);
      await client.login(granted.email, granted.password);

      const resp = await client.post(`/api/v1/servers/${serverId}/channels`, {
        name: "granted-channel",
        type: "text",
      });
      expect(resp.status).toBe(201);
      // Silence unused-var lint: privateChannelName is only referenced here.
      expect(privateChannelName).toBe("private");
    });

    it("agent member with channel ALLOW override can read messages in #private", async () => {
      const agent = await createTestUser({
        email: "granted-agent@test.commune.local",
        username: "grantedagent",
        emailVerified: true,
        actorType: "agent",
      });
      await createTestMember({ userId: agent.user.id, serverId });

      // Deny @everyone VIEW_CHANNELS + SEND_MESSAGES in #private, then add a
      // per-role ALLOW override granting them back to an extra role the agent
      // is assigned. Proves ALLOW overrides unblock individual members.
      await denyChannelPermissionsForEveryone(
        serverId,
        privateChannelId,
        Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
      );
      const extraRoleId = await grantViaExtraRole(
        serverId,
        agent.user.id,
        0n,
        "AgentAccess",
      );
      await testDb.insert(channelPermissionOverrides).values({
        channelId: privateChannelId,
        roleId: extraRoleId,
        allow: Permissions.VIEW_CHANNELS | Permissions.SEND_MESSAGES,
        deny: 0n,
      });
      await recomputePermissionProjectionsForServer(serverId, testDb);

      const client = createTestAuthClient(SERVER_URL);
      await client.login(agent.email, agent.password);

      const resp = await client.get(
        `/api/v1/channels/${privateChannelId}/messages`,
      );
      expect(resp.status).toBe(200);
    });
  });
});
