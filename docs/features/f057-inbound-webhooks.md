# Feature: Inbound Webhooks

**ID**: F057 | **Status**: ✅ Done | **Priority**: P2 | **Size**: L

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

**`webhooks` table**: id, channel_id, server_id, actor_id, name, token_hash, token_prefix, webhook_type (generic/alertmanager/grafana/github/gitlab), created_by_id, created_at, updated_at, deleted_at. Partial indexes on server_id, channel_id, token_prefix filtered on non-deleted.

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
│ (gen/am/gf/gh/gl)│     │ (existing service)│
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
type FormatterFn = (
  payload: unknown,
  meta?: FormatterMeta,
) => {
  content: string;
  components?: ComponentMessage;
};

interface FormatterMeta {
  headers?: Record<string, string>; // Webhook-relevant HTTP headers
}
```

- **generic**: Pass-through `{ content, username?, avatar_url?, components? }`
- **alertmanager**: Adaptive layout based on alert count — 1 alert: AlertBlock + SectionBlock + BadgeGroupBlock + ActionsBlock (View in Prometheus). 2-5 alerts: AccordionBlock with per-alert details. 6+ alerts: TableBlock summary. Uses commonLabels, container with Prometheus accent (#e6522c), relative timestamps.
- **grafana**: Supports both legacy (evalMatches) and unified alerting (alerts[] array with values, silenceURL, dashboardURL, panelURL). Legacy: AlertBlock + TableBlock + SectionBlock + ActionsBlock. Unified single: AlertBlock + StatDeltaBlock (metric values) + SectionBlock + BadgeGroupBlock + ActionsBlock (View Rule, Dashboard, Silence). Unified multi: AccordionBlock (2-5) or TableBlock (6+). Container with Grafana accent (#ff6600).
- **github**: Dispatches on `X-GitHub-Event` header — push, pull_request, issues, issue_comment, workflow_run, release, deployment_status, ping. Rich GenUI layouts with CardBlock, TableBlock (commits), SectionBlock (metadata), BadgeGroupBlock (labels), AlertBlock (CI/deploy status). Link-out buttons via ButtonElement `url` field.
- **gitlab**: Dispatches on `object_kind` body field — push, merge_request, issue, note, pipeline, release, deployment. Uses StepperBlock for pipeline stage visualization (built from `builds[]` array). GitLab orange accent color. Similar GenUI layouts to GitHub with platform-specific field mappings.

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

### GitHub/GitLab Formatters (2026-04-12)

- **Header threading**: `FormatterFn` extended with optional `FormatterMeta` param carrying HTTP headers. Ingest route extracts `x-github-event`, `x-github-delivery`, `x-gitlab-event` and passes through the ingest pipeline. Backward-compatible — existing formatters ignore the extra argument.
- **GitHub event detection**: Primary via `X-GitHub-Event` header; fallback heuristic from body structure (presence of `commits` → push, `pull_request` key → pull_request, etc.)
- **GitLab event detection**: Primary via `object_kind` body field; fallback via `X-Gitlab-Event` header mapped through lookup table ("Merge Request Hook" → "merge_request")
- **Shared VCS utilities** (`formatters/vcs-utils.ts`): `truncate()`, `shortSha()`, `branchFromRef()`, `formatDuration()`, `buildCommitTable()`, `linkButton()`, `buildLabelBadges()`, safe field accessors (`getString`, `getNumber`, `getBool`, `getArray`), truncation constants
- **Link buttons**: Added `url?: string` to `ButtonElement` type (GenUI). When present, frontend opens URL in new tab instead of sending WS interaction. Used for "View PR", "View Pipeline", etc.
- **GitLab StepperBlock**: Pipeline events use StepperBlock built from `builds[]` array — groups jobs by stage, determines per-stage status (completed/error/active/pending), caps at 8 stages
- **No migration needed**: `webhook_type` column is VARCHAR(20), "github"/"gitlab" fit. Just updated type union, Zod schemas, and frontend type selector.

### Alertmanager/Grafana Formatter Improvements (2026-04-12)

- **Alertmanager adaptive layout**: Rewrote to use adaptive layout based on alert count — single alert gets detailed view (AlertBlock + SectionBlock + BadgeGroupBlock + ActionsBlock), 2-5 alerts use AccordionBlock (collapsible per-alert details), 6+ alerts use TableBlock summary. Stays within GenUI's 20-block limit. Added container with Prometheus accent (#e6522c), link-out buttons (View in Prometheus from generatorURL, Alertmanager from externalURL), commonLabels as BadgeGroupBlock, and relative timestamps via `formatRelativeTime()`.
- **Grafana dual-format support**: Rewrote to handle both legacy format (pre-Grafana 8: evalMatches, ruleId) and unified alerting format (Grafana 8+: alerts[] array). Unified format uses StatDeltaBlock for metric values, AccordionBlock for 2-5 alerts, TableBlock for 6+. Link-out buttons: View Rule (generatorURL), Dashboard (dashboardURL), Silence (silenceURL). Container with Grafana accent (#ff6600).
- **Shared utilities expanded**: Added `formatRelativeTime()`, `buildLabelBadgesFromMap()`, `MAX_DESCRIPTION`, `MAX_TABLE_ROWS`, `MAX_ACCORDION_SECTIONS` to `vcs-utils.ts`.

## ADR References

- [ADR-014: Inbound Webhook Design](../adr/014-inbound-webhook-design.md) — token-in-URL vs Authorization header, formatter system design, delivery log retention
