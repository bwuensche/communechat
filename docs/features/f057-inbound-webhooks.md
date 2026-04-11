# Feature: Inbound Webhooks

**ID**: F057 | **Status**: 🚧 In Progress (review fixes applied) | **Priority**: P2 | **Size**: L

## What

Receive alerts and notifications from external services (Prometheus Alertmanager, Grafana, etc.) via webhook URLs bound to specific channels. Each webhook gets its own actor identity (name, avatar) and posts messages using GenUI rich embeds. Built-in formatters transform common service payloads into structured, readable messages.

## Why

- **Ops integration**: Teams need monitoring alerts (Alertmanager, Grafana) in their communication channels
- **Open-source readiness**: First-class webhook support is table stakes for production community platforms
- **Extensible**: Simple formatter pattern makes it trivial for community to add new service integrations

## Dependencies

- F004: Messages (message creation service)
- F045b: API Tokens (token hashing/verification patterns)
- F048: Actors Schema (webhook actor type)
- F044/F050/F052: GenUI Components (rich embed rendering)

## Technical Approach

### Components Affected

| Component      | Change | Details                                                                |
| -------------- | ------ | ---------------------------------------------------------------------- |
| packages/types | New    | `src/webhooks/index.ts` — Webhook, WebhookDelivery, formatter types    |
| packages/types | Modify | `src/entities/index.ts` — Add webhook audit action + target types      |
| packages/db    | New    | Migration 0042 — `webhooks` + `webhook_deliveries` tables              |
| packages/db    | Modify | `src/schema.ts` — Add Drizzle table definitions                        |
| apps/gateway   | New    | `src/modules/webhooks/` — Full module (routes, services, formatters)   |
| apps/gateway   | Modify | `src/index.ts` — Mount routes + delivery cleanup job                   |
| apps/gateway   | Modify | `src/platform/redis.ts` — Rate limit configs                           |
| apps/web       | New    | `src/stores/webhooks.ts` — Zustand store                               |
| apps/web       | New    | `src/components/server/ServerSettings/WebhooksTab.tsx` — Management UI |
| apps/web       | Modify | `src/components/server/ServerSettings/ServerSettings.tsx` — Add tab    |

### Database Schema

**`webhooks` table**: id, channel_id, server_id, actor_id, name, token_hash, token_prefix, webhook_type (generic/alertmanager/grafana), created_by_id, created_at, updated_at, deleted_at. Partial indexes on server_id, channel_id, token_prefix filtered on non-deleted.

**`webhook_deliveries` table**: id, webhook_id, status (success/error), status_code, request_body (truncated 4KB), error_message, message_id, duration_ms, created_at. Composite index on (webhook_id, created_at DESC). 7-day retention with daily cleanup.

### Architecture

```
External Service (Alertmanager/Grafana/custom)
        │
        ▼  POST /api/v1/webhooks/ingest/:webhookId/:token
┌──────────────────┐
│ Ingest Route     │  markPublic() — no user auth
│ (ingest-routes)  │  Token-in-URL verification
└────────┬─────────┘
         │
         ▼
┌──────────────────┐
│ Ingest Service   │  Hash comparison (timingSafeEqual)
│                  │  Rate limit check (30/min)
│                  │  Formatter dispatch
└────────┬─────────┘
         │
         ▼
┌──────────────────┐     ┌──────────────────┐
│ Formatter        │────▶│ createMessage()   │
│ (generic/am/gf)  │     │ (existing service)│
└──────────────────┘     └────────┬─────────┘
                                  │
                         ┌────────┼────────┐
                         ▼        ▼        ▼
                    PostgreSQL  Redis    WebSocket
                    (message)   (pub/sub) (clients)
```

### Webhook URL Format

Discord-style token-in-URL: `https://commune.example.com/api/v1/webhooks/ingest/{webhookId}/{token}`

Simpler for external services — no custom Authorization headers needed.

### Formatter Pattern

```typescript
type FormatterFn = (payload: unknown) => {
  content: string;
  components?: ComponentMessage;
};
```

- **generic**: Pass-through `{ content, username?, avatar_url?, components? }`
- **alertmanager**: `{ alerts: [...] }` → AlertBlock (severity) + CardBlock (details) + BadgeGroupBlock (labels)
- **grafana**: Webhook payload → CardBlock (panel info) + AlertBlock (state) + link

### Security

- SHA-256 hashed tokens (raw shown once on create/regenerate)
- Timing-safe hash comparison via `timingSafeEqual`
- Rate limiting: 30 ingest/min per webhook, 10 creates/hour per user
- CSRF exempt (pre-configured in gateway)
- Audit trail on all management operations
- Delivery body truncated to 4KB in logs
- Soft delete stops accepting payloads immediately

### Permissions

Server admins only (`MANAGE_SERVER` permission) for webhook CRUD. No new permission flag needed — matches existing admin action pattern.

## API Endpoints

### Management (auth required, MANAGE_SERVER)

| Method | Path                                                       | Description          |
| ------ | ---------------------------------------------------------- | -------------------- |
| POST   | `/api/v1/servers/:serverId/webhooks`                       | Create webhook       |
| GET    | `/api/v1/servers/:serverId/webhooks`                       | List server webhooks |
| GET    | `/api/v1/servers/:serverId/webhooks/:webhookId`            | Get webhook          |
| PATCH  | `/api/v1/servers/:serverId/webhooks/:webhookId`            | Update webhook       |
| DELETE | `/api/v1/servers/:serverId/webhooks/:webhookId`            | Delete webhook       |
| POST   | `/api/v1/servers/:serverId/webhooks/:webhookId/regenerate` | Regenerate token     |
| POST   | `/api/v1/servers/:serverId/webhooks/:webhookId/test`       | Test webhook         |
| GET    | `/api/v1/servers/:serverId/webhooks/:webhookId/deliveries` | Delivery log         |

### Ingest (public, token-in-URL)

| Method | Path                                        | Description     |
| ------ | ------------------------------------------- | --------------- |
| POST   | `/api/v1/webhooks/ingest/:webhookId/:token` | Receive payload |

## Implementation Notes

- Webhook actor created with `actorType: "webhook"`, added to server members for permission inheritance
- Uses existing `createMessage()` service — messages appear naturally with webhook identity
- GenUI components render automatically via existing message renderer
- Frontend filters webhook actors from member lists
