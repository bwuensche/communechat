// F057: Inbound Webhooks — Zustand store

import { create } from "zustand";
import type {
  Webhook,
  WebhookWithChannel,
  WebhookCreateInput,
  WebhookUpdateInput,
  WebhookCreateResponse,
  WebhookRegenerateResponse,
  WebhookDelivery,
} from "@commune/types";
import { api } from "../lib/rpc";
import { apiCall, withLoading } from "../lib/api-helpers";

interface WebhookState {
  webhooks: Map<string, WebhookWithChannel[]>; // serverId → webhooks
  deliveries: Map<string, WebhookDelivery[]>; // webhookId → deliveries
  loading: boolean;
  error: string | null;

  // Actions
  fetchWebhooks: (serverId: string) => Promise<void>;
  createWebhook: (
    serverId: string,
    data: WebhookCreateInput,
  ) => Promise<WebhookCreateResponse | null>;
  updateWebhook: (
    serverId: string,
    webhookId: string,
    data: WebhookUpdateInput,
  ) => Promise<boolean>;
  deleteWebhook: (serverId: string, webhookId: string) => Promise<boolean>;
  regenerateToken: (
    serverId: string,
    webhookId: string,
  ) => Promise<WebhookRegenerateResponse | null>;
  testWebhook: (serverId: string, webhookId: string) => Promise<boolean>;
  fetchDeliveries: (serverId: string, webhookId: string) => Promise<void>;
  clearError: () => void;
}

export const useWebhookStore = create<WebhookState>((set, get) => ({
  webhooks: new Map(),
  deliveries: new Map(),
  loading: false,
  error: null,

  fetchWebhooks: async (serverId) => {
    return withLoading(set, async () => {
      const data = await apiCall<WebhookWithChannel[]>(
        api.api.v1.servers[":serverId"].webhooks.$get({
          param: { serverId },
        }),
        "Failed to fetch webhooks",
      );
      const newMap = new Map(get().webhooks);
      newMap.set(serverId, data);
      set({ webhooks: newMap });
    });
  },

  createWebhook: async (serverId, data) => {
    return (await withLoading(
      set,
      async () => {
        const result = await apiCall<WebhookCreateResponse>(
          api.api.v1.servers[":serverId"].webhooks.$post({
            param: { serverId },
            json: data,
          }),
          "Failed to create webhook",
        );
        // Refresh the list so the new webhook with channelName appears
        const listData = await apiCall<WebhookWithChannel[]>(
          api.api.v1.servers[":serverId"].webhooks.$get({
            param: { serverId },
          }),
          "Failed to refresh webhooks",
        );
        const newMap = new Map(get().webhooks);
        newMap.set(serverId, listData);
        set({ webhooks: newMap });
        return result;
      },
      { rethrow: true },
    )) as WebhookCreateResponse;
  },

  updateWebhook: async (serverId, webhookId, data) => {
    return (await withLoading(
      set,
      async () => {
        const updated = await apiCall<Webhook>(
          api.api.v1.servers[":serverId"].webhooks[":webhookId"].$patch({
            param: { serverId, webhookId },
            json: data,
          }),
          "Failed to update webhook",
        );
        const newMap = new Map(get().webhooks);
        const items = newMap.get(serverId) || [];
        const idx = items.findIndex((w) => w.id === webhookId);
        if (idx !== -1) {
          const updatedItems = [...items];
          const existing = updatedItems[idx]!;
          // Preserve channelName from existing item (PATCH response is Webhook, not WebhookWithChannel)
          updatedItems[idx] = {
            ...existing,
            ...updated,
            channelName: existing.channelName,
          };
          newMap.set(serverId, updatedItems);
          set({ webhooks: newMap });
        }
        return true;
      },
      { rethrow: true },
    )) as boolean;
  },

  deleteWebhook: async (serverId, webhookId) => {
    return (await withLoading(
      set,
      async () => {
        await apiCall<unknown>(
          api.api.v1.servers[":serverId"].webhooks[":webhookId"].$delete({
            param: { serverId, webhookId },
          }),
          "Failed to delete webhook",
        );
        const newMap = new Map(get().webhooks);
        const items = newMap.get(serverId) || [];
        newMap.set(
          serverId,
          items.filter((w) => w.id !== webhookId),
        );
        set({ webhooks: newMap });
        return true;
      },
      { rethrow: true },
    )) as boolean;
  },

  regenerateToken: async (serverId, webhookId) => {
    return (await withLoading(
      set,
      async () => {
        const result = await apiCall<WebhookRegenerateResponse>(
          api.api.v1.servers[":serverId"].webhooks[
            ":webhookId"
          ].regenerate.$post({
            param: { serverId, webhookId },
          }),
          "Failed to regenerate token",
        );
        return result;
      },
      { rethrow: true },
    )) as WebhookRegenerateResponse;
  },

  testWebhook: async (serverId, webhookId) => {
    return (await withLoading(
      set,
      async () => {
        await apiCall<unknown>(
          api.api.v1.servers[":serverId"].webhooks[":webhookId"].test.$post({
            param: { serverId, webhookId },
          }),
          "Failed to send test webhook",
        );
        return true;
      },
      { rethrow: true },
    )) as boolean;
  },

  fetchDeliveries: async (serverId, webhookId) => {
    return withLoading(set, async () => {
      const data = await apiCall<WebhookDelivery[]>(
        api.api.v1.servers[":serverId"].webhooks[":webhookId"].deliveries.$get({
          param: { serverId, webhookId },
          query: {},
        }),
        "Failed to fetch deliveries",
      );
      const newMap = new Map(get().deliveries);
      newMap.set(webhookId, data);
      set({ deliveries: newMap });
    });
  },

  clearError: () => set({ error: null }),
}));
