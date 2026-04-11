// F057: Webhook store tests

import { describe, it, expect, beforeEach, vi } from "vitest";

// Mock BroadcastChannel (required by some store dependencies)
vi.stubGlobal(
  "BroadcastChannel",
  vi.fn().mockImplementation(() => ({
    postMessage: vi.fn(),
    onmessage: null,
    close: vi.fn(),
  })),
);

// Mock fetch — the Hono RPC client calls fetch under the hood
const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

import { useWebhookStore } from "./webhooks";
import type {
  WebhookWithChannel,
  WebhookCreateResponse,
  WebhookRegenerateResponse,
  WebhookDelivery,
} from "@commune/types";

function mockJsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(data),
    headers: new Headers(),
  } as unknown as Response;
}

const serverId = "server-1";
const webhookId = "webhook-1";

const sampleWebhook: WebhookWithChannel = {
  id: webhookId,
  channelId: "channel-1",
  serverId,
  actorId: "actor-1",
  name: "Test Webhook",
  tokenPrefix: "cwh_abcdefgh",
  webhookType: "generic",
  createdById: "user-1",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
  channelName: "general",
};

describe("webhook store", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useWebhookStore.setState({
      webhooks: new Map(),
      deliveries: new Map(),
      loading: false,
      error: null,
    });
  });

  describe("fetchWebhooks", () => {
    it("should fetch and store webhooks for a server", async () => {
      mockFetch.mockResolvedValueOnce(mockJsonResponse([sampleWebhook]));

      await useWebhookStore.getState().fetchWebhooks(serverId);

      const state = useWebhookStore.getState();
      expect(state.webhooks.get(serverId)).toEqual([sampleWebhook]);
      expect(state.loading).toBe(false);
      expect(state.error).toBeNull();
    });

    it("should set error on failure", async () => {
      mockFetch.mockResolvedValueOnce(
        mockJsonResponse({ message: "Server error" }, 500),
      );

      await useWebhookStore.getState().fetchWebhooks(serverId);

      const state = useWebhookStore.getState();
      expect(state.error).toBe("Server error");
      expect(state.loading).toBe(false);
    });
  });

  describe("createWebhook", () => {
    it("should create webhook, refresh list, and return response", async () => {
      const createResponse: WebhookCreateResponse = {
        webhook: { ...sampleWebhook },
        token: "cwh_raw_token_here",
        url: "http://localhost:3000/api/v1/webhooks/ingest/webhook-1/cwh_raw_token_here",
      };

      // First call: POST create, second call: GET refresh list
      mockFetch
        .mockResolvedValueOnce(mockJsonResponse(createResponse))
        .mockResolvedValueOnce(mockJsonResponse([sampleWebhook]));

      const result = await useWebhookStore.getState().createWebhook(serverId, {
        name: "Test Webhook",
        channelId: "channel-1",
      });

      expect(result).toBeDefined();
      expect(result!.token).toBe("cwh_raw_token_here");
      expect(useWebhookStore.getState().webhooks.get(serverId)).toEqual([
        sampleWebhook,
      ]);
    });
  });

  describe("deleteWebhook", () => {
    it("should remove webhook from local state", async () => {
      // Pre-populate
      useWebhookStore.setState({
        webhooks: new Map([[serverId, [sampleWebhook]]]),
      });

      mockFetch.mockResolvedValueOnce(mockJsonResponse({ deleted: true }));

      const result = await useWebhookStore
        .getState()
        .deleteWebhook(serverId, webhookId);

      expect(result).toBe(true);
      expect(useWebhookStore.getState().webhooks.get(serverId)).toEqual([]);
    });
  });

  describe("regenerateToken", () => {
    it("should return new token and url", async () => {
      const regenerateResponse: WebhookRegenerateResponse = {
        token: "cwh_new_token",
        url: "http://localhost:3000/api/v1/webhooks/ingest/webhook-1/cwh_new_token",
      };

      mockFetch.mockResolvedValueOnce(mockJsonResponse(regenerateResponse));

      const result = await useWebhookStore
        .getState()
        .regenerateToken(serverId, webhookId);

      expect(result).toBeDefined();
      expect(result!.token).toBe("cwh_new_token");
    });
  });

  describe("testWebhook", () => {
    it("should return true on success", async () => {
      mockFetch.mockResolvedValueOnce(mockJsonResponse({ messageId: "msg-1" }));

      const result = await useWebhookStore
        .getState()
        .testWebhook(serverId, webhookId);

      expect(result).toBe(true);
    });
  });

  describe("fetchDeliveries", () => {
    it("should fetch and store deliveries for a webhook", async () => {
      const delivery: WebhookDelivery = {
        id: "delivery-1",
        webhookId,
        status: "success",
        statusCode: 200,
        errorMessage: null,
        messageId: "msg-1",
        durationMs: 42,
        createdAt: "2026-01-01T00:00:00Z",
      };

      mockFetch.mockResolvedValueOnce(mockJsonResponse([delivery]));

      await useWebhookStore.getState().fetchDeliveries(serverId, webhookId);

      const state = useWebhookStore.getState();
      expect(state.deliveries.get(webhookId)).toEqual([delivery]);
    });
  });

  describe("clearError", () => {
    it("should clear the error state", () => {
      useWebhookStore.setState({ error: "Something went wrong" });
      useWebhookStore.getState().clearError();
      expect(useWebhookStore.getState().error).toBeNull();
    });
  });
});
