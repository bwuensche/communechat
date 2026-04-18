// F065: Integration tests — agent bindings can target a category

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestCategory,
  truncateAllTables,
  testDb,
  type TestAuthClient,
} from "@commune/test-utils";
import { servers, type UserRecord, type ServerRecord } from "@commune/db";
import { eq } from "drizzle-orm";

const SERVER_URL = "http://localhost:3333";

interface AgentCreateResponse {
  agent: { id: string; username: string };
  token: { token: string };
}

interface BindingResponse {
  id: string;
  serverId: string;
  agentId: string;
  targetType: "channel" | "thread" | "dm" | "category";
  targetId: string;
  priority: number;
  enabled: boolean;
}

async function enableAgents(serverId: string): Promise<void> {
  await testDb
    .update(servers)
    .set({ agentsEnabled: true, maxAgentsPerUser: 3 })
    .where(eq(servers.id, serverId));
}

describe("F065: agent bindings — category target", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let primary: { server: ServerRecord };
  let secondary: { server: ServerRecord };
  let agentId: string;

  beforeAll(async () => {
    client = createTestAuthClient(SERVER_URL);
  });

  beforeEach(async () => {
    await truncateAllTables();
    client.clearAllCookies();

    owner = await createTestUser({
      email: "f065-owner@test.commune.local",
      username: "f065owner",
      emailVerified: true,
    });

    primary = await createTestServer({
      ownerId: owner.user.id,
      name: "F065 Primary",
    });
    secondary = await createTestServer({
      ownerId: owner.user.id,
      name: "F065 Secondary",
    });

    await enableAgents(primary.server.id);

    await client.login(owner.email, owner.password);

    const res = await client.post(
      `/api/v1/servers/${primary.server.id}/agents`,
      {
        username: "f065-bot",
        displayName: "F065 Bot",
        ownerId: owner.user.id,
      },
    );
    expect(res.status).toBe(201);
    const created = (await res.json()) as AgentCreateResponse;
    agentId = created.agent.id;
  });

  it("creates a binding with target_type='category' for a same-server category", async () => {
    const { id: categoryId } = await createTestCategory({
      serverId: primary.server.id,
      name: "Support",
    });

    const res = await client.post(
      `/api/v1/servers/${primary.server.id}/agent-bindings`,
      {
        agentId,
        targetType: "category",
        targetId: categoryId,
      },
    );

    expect(res.status).toBe(201);
    const binding = (await res.json()) as BindingResponse;
    expect(binding.targetType).toBe("category");
    expect(binding.targetId).toBe(categoryId);
    expect(binding.serverId).toBe(primary.server.id);
    expect(binding.agentId).toBe(agentId);
  });

  it("rejects category bindings when the category belongs to a different server", async () => {
    const { id: foreignCategoryId } = await createTestCategory({
      serverId: secondary.server.id,
      name: "Legal",
    });

    const res = await client.post(
      `/api/v1/servers/${primary.server.id}/agent-bindings`,
      {
        agentId,
        targetType: "category",
        targetId: foreignCategoryId,
      },
    );

    expect(res.status).toBe(400);
  });

  it("rejects a duplicate category binding for the same agent", async () => {
    const { id: categoryId } = await createTestCategory({
      serverId: primary.server.id,
      name: "Ops",
    });

    const first = await client.post(
      `/api/v1/servers/${primary.server.id}/agent-bindings`,
      { agentId, targetType: "category", targetId: categoryId },
    );
    expect(first.status).toBe(201);

    const dup = await client.post(
      `/api/v1/servers/${primary.server.id}/agent-bindings`,
      { agentId, targetType: "category", targetId: categoryId },
    );
    // Duplicate rejected; surface is 400 (DUPLICATE_BINDING / CREATE_FAILED both
    // resolve here — the unique-violation classification in binding-service is
    // pre-existing and not in F065 scope).
    expect(dup.status).toBe(400);
  });
});
