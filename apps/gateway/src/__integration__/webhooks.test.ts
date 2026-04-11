// Integration tests for Inbound Webhooks (F057)
// Tests webhook CRUD, token operations, ingest, and delivery log

import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import {
  createTestAuthClient,
  createTestUser,
  createTestServer,
  createTestMember,
  truncateAllTables,
  type TestAuthClient,
} from "@commune/test-utils";
import type { UserRecord, ServerRecord, ChannelRecord } from "@commune/db";

const SERVER_URL = "http://localhost:3333";

interface WebhookResponse {
  id: string;
  channelId: string;
  serverId: string;
  actorId: string;
  name: string;
  tokenPrefix: string;
  webhookType: string;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

interface WebhookCreateResponse {
  webhook: WebhookResponse;
  token: string;
  url: string;
}

interface WebhookRegenerateResponse {
  token: string;
  url: string;
}

interface DeliveryResponse {
  id: string;
  webhookId: string;
  status: "success" | "error";
  statusCode: number | null;
  errorMessage: string | null;
  messageId: string | null;
  durationMs: number | null;
  createdAt: string;
}

interface ErrorResponse {
  code: string;
  message: string;
}

describe("Inbound Webhooks (F057)", () => {
  let client: TestAuthClient;
  let owner: { user: UserRecord; email: string; password: string };
  let member: { user: UserRecord; email: string; password: string };
  let testServer: { server: ServerRecord; defaultChannel?: ChannelRecord };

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

    testServer = await createTestServer({
      ownerId: owner.user.id,
      name: "Webhook Test Server",
    });

    await createTestMember({
      userId: member.user.id,
      serverId: testServer.server.id,
    });
  });

  // Helper to create a webhook and return the full response
  async function createWebhook(
    channelId: string,
    overrides: Record<string, unknown> = {},
  ): Promise<WebhookCreateResponse> {
    const response = await client.post(
      `/api/v1/servers/${testServer.server.id}/webhooks`,
      {
        name: "Test Webhook",
        channelId,
        webhookType: "generic",
        ...overrides,
      },
    );
    expect(response.status).toBe(201);
    return (await response.json()) as WebhookCreateResponse;
  }

  describe("POST /api/v1/servers/:serverId/webhooks (Create)", () => {
    it("should create a webhook and return token", async () => {
      await client.login(owner.email, owner.password);
      const channelId = testServer.defaultChannel!.id;

      const data = await createWebhook(channelId);

      expect(data.webhook).toBeDefined();
      expect(data.webhook.name).toBe("Test Webhook");
      expect(data.webhook.channelId).toBe(channelId);
      expect(data.webhook.webhookType).toBe("generic");
      expect(data.webhook.serverId).toBe(testServer.server.id);
      expect(data.token).toBeDefined();
      expect(data.token).toMatch(/^cwh_/);
      expect(data.url).toContain("/api/v1/webhooks/ingest/");
      expect(data.url).toContain(data.token);
    });

    it("should create alertmanager type webhook", async () => {
      await client.login(owner.email, owner.password);
      const data = await createWebhook(testServer.defaultChannel!.id, {
        name: "Alertmanager",
        webhookType: "alertmanager",
      });
      expect(data.webhook.webhookType).toBe("alertmanager");
    });

    it("should reject non-admin member", async () => {
      await client.login(member.email, member.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/webhooks`,
        {
          name: "Test",
          channelId: testServer.defaultChannel!.id,
          webhookType: "generic",
        },
      );
      expect(response.status).toBe(403);
    });

    it("should reject invalid channel ID", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/webhooks`,
        {
          name: "Test",
          channelId: "00000000-0000-0000-0000-000000000000",
          webhookType: "generic",
        },
      );
      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it("should reject empty name", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/webhooks`,
        {
          name: "",
          channelId: testServer.defaultChannel!.id,
        },
      );
      expect(response.status).toBe(400);
    });
  });

  describe("GET /api/v1/servers/:serverId/webhooks (List)", () => {
    it("should list webhooks for server", async () => {
      await client.login(owner.email, owner.password);
      const channelId = testServer.defaultChannel!.id;

      await createWebhook(channelId, { name: "Webhook A" });
      await createWebhook(channelId, { name: "Webhook B" });

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/webhooks`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as WebhookResponse[];
      expect(data.length).toBe(2);
    });

    it("should not include deleted webhooks", async () => {
      await client.login(owner.email, owner.password);
      const channelId = testServer.defaultChannel!.id;

      const created = await createWebhook(channelId);
      await client.delete(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}`,
      );

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/webhooks`,
      );
      const data = (await response.json()) as WebhookResponse[];
      expect(data.length).toBe(0);
    });

    it("should reject non-admin member", async () => {
      await client.login(member.email, member.password);

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/webhooks`,
      );
      expect(response.status).toBe(403);
    });
  });

  describe("PATCH /api/v1/servers/:serverId/webhooks/:webhookId (Update)", () => {
    it("should update webhook name", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}`,
        { name: "Updated Name" },
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as WebhookResponse;
      expect(data.name).toBe("Updated Name");
    });

    it("should update webhook type", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}`,
        { webhookType: "alertmanager" },
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as WebhookResponse;
      expect(data.webhookType).toBe("alertmanager");
    });

    it("should return 404 for non-existent webhook", async () => {
      await client.login(owner.email, owner.password);

      const response = await client.patch(
        `/api/v1/servers/${testServer.server.id}/webhooks/00000000-0000-0000-0000-000000000000`,
        { name: "X" },
      );
      expect(response.status).toBe(404);
    });
  });

  describe("DELETE /api/v1/servers/:serverId/webhooks/:webhookId", () => {
    it("should soft delete a webhook", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await client.delete(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as { deleted: true };
      expect(data.deleted).toBe(true);

      // Verify it's gone from the list
      const listResponse = await client.get(
        `/api/v1/servers/${testServer.server.id}/webhooks`,
      );
      const list = (await listResponse.json()) as WebhookResponse[];
      expect(list.length).toBe(0);
    });
  });

  describe("POST .../regenerate (Token Regeneration)", () => {
    it("should regenerate token and return new URL", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}/regenerate`,
        {},
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as WebhookRegenerateResponse;
      expect(data.token).toBeDefined();
      expect(data.token).toMatch(/^cwh_/);
      expect(data.token).not.toBe(created.token); // New token
      expect(data.url).toContain(data.token);
    });

    it("should invalidate old token after regeneration", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      // Regenerate
      await client.post(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}/regenerate`,
        {},
      );

      // Old token should fail on ingest
      const ingestResponse = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "test" }),
        },
      );
      expect(ingestResponse.status).toBe(401);
    });
  });

  describe("POST .../test (Test Message)", () => {
    it("should send a test message", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await client.post(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}/test`,
        {},
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as { messageId: string };
      expect(data.messageId).toBeDefined();
    });
  });

  describe("POST /api/v1/webhooks/ingest/:webhookId/:token", () => {
    it("should accept a valid generic payload", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      // Ingest is public — no auth cookies needed
      const response = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "Alert: server is on fire" }),
        },
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as { ok: true; messageId: string };
      expect(data.ok).toBe(true);
      expect(data.messageId).toBeDefined();
    });

    it("should reject invalid token", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/cwh_invalid_token_here`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "test" }),
        },
      );
      expect(response.status).toBe(401);
    });

    it("should return 401 for non-existent webhook ID (prevents enumeration)", async () => {
      const response = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/00000000-0000-0000-0000-000000000000/cwh_fake`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "test" }),
        },
      );
      expect(response.status).toBe(401);
    });

    it("should reject invalid JSON", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "not json",
        },
      );
      expect(response.status).toBe(400);
    });

    it("should reject payload with no content or components", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      const response = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "bot" }),
        },
      );
      expect(response.status).toBe(400);
    });

    it("should reject ingest to a deleted webhook", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      // Delete the webhook
      await client.delete(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}`,
      );

      // Try to ingest
      const response = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "test" }),
        },
      );
      expect(response.status).toBe(401);
    });

    it("should accept alertmanager-formatted payload", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id, {
        webhookType: "alertmanager",
      });

      const response = await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version: "4",
            groupKey: "test",
            status: "firing",
            alerts: [
              {
                status: "firing",
                labels: { alertname: "TestAlert", instance: "localhost:9090" },
                annotations: { description: "Test alert fired" },
                startsAt: "2026-01-01T00:00:00Z",
                endsAt: "0001-01-01T00:00:00Z",
                generatorURL: "http://prometheus:9090",
              },
            ],
          }),
        },
      );
      expect(response.status).toBe(200);
    });
  });

  describe("GET .../deliveries (Delivery Log)", () => {
    it("should return delivery log after ingest", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      // Send a payload to generate a delivery
      await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: "delivery test" }),
        },
      );

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}/deliveries`,
      );
      expect(response.status).toBe(200);

      const data = (await response.json()) as DeliveryResponse[];
      expect(data.length).toBeGreaterThanOrEqual(1);
      expect(data[0]!.status).toBe("success");
      expect(data[0]!.messageId).toBeDefined();
    });

    it("should log failed deliveries", async () => {
      await client.login(owner.email, owner.password);
      const created = await createWebhook(testServer.defaultChannel!.id);

      // Send an invalid payload to generate a failed delivery
      await fetch(
        `${SERVER_URL}/api/v1/webhooks/ingest/${created.webhook.id}/${created.token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ noContent: true }),
        },
      );

      const response = await client.get(
        `/api/v1/servers/${testServer.server.id}/webhooks/${created.webhook.id}/deliveries`,
      );
      const data = (await response.json()) as DeliveryResponse[];
      expect(data.length).toBeGreaterThanOrEqual(1);
      expect(data[0]!.status).toBe("error");
      expect(data[0]!.errorMessage).toBeDefined();
    });
  });
});
