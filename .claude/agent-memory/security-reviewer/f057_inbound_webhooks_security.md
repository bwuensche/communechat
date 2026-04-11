---
name: F057 Inbound Webhooks Security Patterns
description: Security findings from review of inbound webhook feature (service.ts, ingest-service.ts, ingest-routes.ts, routes.ts, formatters)
type: project
---

Reviewed Apr 2026. Feature adds webhook ingestion for Alertmanager/Grafana → Commune channels.

## Key Findings

### NOT_FIXED Issues

- **Delivery log requestBody stored in full (up to 1MB)** — `logDelivery()` in `ingest-service.ts:150-161`
  saves the raw `requestBody: requestBody ?? null` with no truncation. The `request_body` column
  is `TEXT` (unbounded). A webhook sender can fill the DB with 1MB rows per request (rate limit 30/min
  = 30MB/min per webhookId). Fix: truncate to 4096 chars before insert.

- **Webhook enumeration oracle on ingest endpoint** — `ingest-service.ts:52-53` returns
  `err("NOT_FOUND", "Webhook not found")` for unknown webhookIds, which maps to HTTP 404 via route-helpers.
  `err("TOKEN_INVALID", ...)` returns 401. This gives an unauthenticated caller a valid webhook-ID
  existence oracle: 404 = webhook doesn't exist, 401 = webhook exists but token is wrong.
  Fix: return a uniform 401 for both cases (never 404 from the ingest path).

- **Formatter input missing array-length caps** — Alertmanager formatter in `alertmanager.ts`
  iterates `data.alerts` with no upper bound. A crafted payload with 10,000 alerts creates 30,000
  GenUI blocks. Same for `evalMatches` in `grafana.ts`. Fix: add `MAX_ALERTS = 50` and
  `MAX_EVAL_MATCHES = 100` caps with throws.

- **Formatter label/annotation values unsanitized string interpolation** — Alertmanager formatter
  builds `fields` arrays (`**Instance:** ${instance}`, `**Started:** ${date}`) from untrusted
  `alert.labels` and `alert.annotations`. These strings flow into GenUI `section` block `fields`
  arrays, which are rendered as markdown. Malicious Alertmanager label values could inject
  markdown formatting. Low direct impact (markdown only, not HTML), but worth bounding label value
  lengths. Add `.slice(0, 256)` on all user-controlled string interpolations.

- **generatorURL from Alertmanager not included in output** — `generatorURL` is in the type
  definition but never used in formatter output. Not a bug, but if it were added in future, it
  would need URL validation (scheme: http/https only) before embedding. Track as future risk.

- **updateWebhook DB UPDATE clause missing serverId** — `service.ts:311-315`: final `.where(eq(webhooks.id, webhookId))` doesn't include `eq(webhooks.serverId, serverId)`. The pre-read
  at line 283-289 validates serverId, so there's no direct bypass, but the update could theoretically
  race a concurrent move. Same pattern in deleteWebhook (line 380-383) and regenerateToken (line 428-431).
  Defense-in-depth: add serverId to the final WHERE clauses.

## Confirmed Safe

- Token generation: `randomBytes(48)` → base64url, stored as SHA-256 hex, timing-safe comparison with `timingSafeEqual`. Correct.
- CSRF exemption: `"/api/v1/webhooks"` exempt path uses `startsWith()` and only covers the ingest
  path (`/api/v1/webhooks/ingest/...`). Management routes at `/api/v1/servers/:serverId/webhooks`
  do NOT start with this prefix — correctly NOT exempt. CSRF enforced on management mutations.
- Delivery log does NOT store the raw token (token is in URL path, not body; rawBody is the POST body).
- `avatarUrl` on webhook create: Zod validates `z.string().url().max(512)`. Stored in DB, not fetched
  server-side — no SSRF.
- Rate limits: 30/min per webhookId (ingest), 10/hr per userId (create). Appropriate.
- body-limit middleware: global 1MB cap via `bodyLimit()` in `index.ts`. Applies to ingest endpoint.
  However, bodies up to 1MB are stored verbatim — see truncation issue above.
- MANAGE_SERVER permission checked before all management operations. No TOCTOU between check and write.
- Soft-delete (`isNull(webhooks.deletedAt)`) applied correctly in all lookup queries.
- channels table has no `deletedAt` — hard-deleted via CASCADE. Missing `isNull` on `verifyChannelInServer` is not a bug.
- `webhookToPublic()` strips `tokenHash` before returning to client. Token hash never exposed.
- Generic formatter requires `content` or `components` — no empty messages.

## Architecture Notes

- CSRF exempt path `/api/v1/webhooks` (prefix match) covers only ingest, NOT management routes.
  Ingest is intentionally CSRF-exempt (public, token-auth only).
- Route security policy classifies ingest as `auth: "webhook-signature"` — this is documentation-only
  (route-security.ts is a policy map, not enforced middleware). Actual auth is the token-in-URL check.
- Delivery log `requestBody` column is `TEXT` (schema.ts:1341) — no DB-level size constraint.
  Application-level truncation is the only protection layer.
