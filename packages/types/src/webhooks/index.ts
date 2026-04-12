// F057: Inbound Webhooks — Type Definitions

export type WebhookType =
  | "generic"
  | "alertmanager"
  | "grafana"
  | "github"
  | "gitlab";

export interface Webhook {
  id: string;
  channelId: string;
  serverId: string;
  actorId: string;
  name: string;
  tokenPrefix: string;
  webhookType: WebhookType;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookWithChannel extends Webhook {
  channelName: string;
}

export interface WebhookCreateInput {
  name: string;
  channelId: string;
  webhookType?: WebhookType;
  avatarUrl?: string;
}

export interface WebhookUpdateInput {
  name?: string;
  channelId?: string;
  webhookType?: WebhookType;
}

export interface WebhookCreateResponse {
  webhook: Webhook;
  token: string;
  url: string;
}

export interface WebhookRegenerateResponse {
  token: string;
  url: string;
}

export type WebhookDeliveryStatus = "success" | "error";

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  status: WebhookDeliveryStatus;
  statusCode: number | null;
  errorMessage: string | null;
  messageId: string | null;
  durationMs: number | null;
  createdAt: string;
}

// Generic webhook ingest payload
export interface WebhookIngestPayload {
  content?: string;
  username?: string;
  avatar_url?: string;
  components?: unknown;
}

// Formatter result
export interface WebhookFormatterResult {
  content: string;
  components?: unknown;
}

// Audit action types
export type WebhookAuditAction =
  | "WEBHOOK_CREATE"
  | "WEBHOOK_UPDATE"
  | "WEBHOOK_DELETE"
  | "WEBHOOK_TOKEN_REGENERATE";
