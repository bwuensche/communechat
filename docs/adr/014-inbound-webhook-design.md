# ADR-014: Inbound Webhook Design

## Status

Accepted

## Context

F057 adds an inbound webhook system that allows external services (Alertmanager, Grafana, GitHub, GitLab) to post messages to Commune channels. Three related design decisions were made together:

1. **Authentication model**: How external services identify themselves when posting to the ingest endpoint
2. **Payload handling**: Whether to pass raw payloads through or transform them into rich messages
3. **Delivery observability**: Whether to keep a history of webhook deliveries and for how long

## Decision

### Token-in-URL Authentication

Use Discord-style token-in-URL authentication: `POST /api/v1/webhooks/ingest/:webhookId/:token`

- The raw token is shown once at creation and regeneration time; never stored
- Only the SHA-256 hash of the token is stored in the database (same pattern as ADR-011)
- The `token_prefix` column stores the first 8 characters for display
- Lookup flow: extract prefix from URL token -> query `webhooks` by prefix -> SHA-256 hash the full token -> timing-safe compare against stored `token_hash`
- The ingest route is marked `markPublic()` — no session auth required, token in URL is the credential

### Webhook Actor Identity

Each webhook gets a dedicated `actorType: "webhook"` row in the `actors` table. The webhook actor is added to server members so it inherits server permissions naturally via the existing membership model. Messages posted by webhooks appear with the webhook's configured name and avatar, identical to how agent and human messages appear.

### Built-in Formatter Dispatch

Incoming payloads are dispatched through a formatter registry keyed on `webhook_type` (generic, alertmanager, grafana, github, gitlab). Each formatter transforms the raw payload into `{ content, components? }` where `components` is a GenUI `ComponentMessage`. The ingest route passes optional `FormatterMeta` (relevant HTTP headers such as `X-GitHub-Event`) to formatters that need them.

Formatter behaviors:

- **generic**: Pass-through for `{ content, username?, avatar_url?, components? }`
- **alertmanager**: Adaptive layout — single alert gets AlertBlock + detail blocks; 2-5 use AccordionBlock; 6+ use TableBlock. Prometheus accent color (#e6522c)
- **grafana**: Dual-format support for legacy (evalMatches) and unified alerting (alerts[] array). Grafana accent color (#ff6600)
- **github**: Dispatches on `X-GitHub-Event` header across push, pull_request, issues, issue_comment, workflow_run, release, deployment_status, ping
- **gitlab**: Dispatches on `object_kind` body field across push, merge_request, issue, note, pipeline, release, deployment. Uses StepperBlock for pipeline stage visualization

### 7-Day Delivery Log Retention

Webhook deliveries are recorded in a `webhook_deliveries` table: webhook_id, status (success/error), status_code, truncated request body (4KB cap), error_message, message_id, duration_ms, created_at. A daily cleanup job prunes rows older than 7 days. Delivery history is exposed via `GET /api/v1/servers/:serverId/webhooks/:webhookId/deliveries`.

## Consequences

### Positive

- **Zero-configuration for external services**: Alertmanager, Grafana, GitHub, GitLab all support webhook URLs with credentials embedded — no custom header configuration required
- **Consistent token security model**: Reuses the proven SHA-256 prefix-hash pattern from ADR-011; raw tokens are never stored
- **Natural permission inheritance**: Webhook actors as server members means the existing RBAC model covers them without new permission primitives
- **Rich observability out of the box**: Delivery log gives operators visibility into failed deliveries, latency, and request bodies without third-party tooling
- **Extensible formatter pattern**: Adding a new service formatter requires only implementing `FormatterFn` and registering it — no ingest pipeline changes
- **GenUI reuse**: Formatters produce standard GenUI `ComponentMessage` structures rendered by the existing message renderer with no frontend changes per formatter

### Negative

- **Token in URL appears in server logs**: HTTP access logs, reverse proxy logs, and external service audit logs will contain the raw token. Mitigation: rate limiting (30/min per webhook), soft-delete stops acceptance immediately, token rotation is a first-class operation
- **No per-event signature verification**: Services like GitHub offer HMAC payload signatures (`X-Hub-Signature-256`) as a second factor. The current design only validates the URL token, not the payload integrity
- **Formatter maintenance surface**: Each built-in formatter encodes assumptions about external service payload schemas; schema changes in Alertmanager/Grafana/GitHub/GitLab may require formatter updates
- **7-day retention is a fixed policy**: There is no per-webhook or per-server retention configuration

### Neutral

- The `webhook_type` column (VARCHAR 20) gates formatter dispatch; adding a new type requires a type-union update and Zod schema change but no migration
- Webhook actors appear in the actors table alongside human and agent actors; the frontend must filter them from member lists

## Alternatives Considered

### Authorization Header Instead of Token-in-URL

- Pros: Token does not appear in URLs or server access logs; aligns with Bearer token conventions
- Cons: Alertmanager, Grafana, and many monitoring tools have native webhook support where the entire credential is the URL. Requiring a custom `Authorization` header means either using a script/proxy layer or the tool does not support it at all
- **Rejected**: The primary integration targets (Alertmanager, Grafana) are URL-only; an Authorization header would block the core use case

### Generic Pass-Through Only (No Formatter System)

- Pros: Simpler ingest pipeline; no formatter maintenance burden; external services could pre-format payloads
- Cons: Alertmanager and Grafana send structured JSON that cannot be configured to emit Commune GenUI JSON. Operators would receive raw JSON blobs as message content with no formatting. The value of webhook integration depends heavily on readable messages
- **Rejected**: Pass-through alone does not satisfy the ops-integration use case; unformatted Alertmanager payloads are not useful as chat messages

### No Delivery Log

- Pros: Simpler schema; no cleanup job; no storage cost
- Cons: When a webhook stops posting, operators have no way to distinguish "external service stopped sending" from "Commune is rejecting deliveries". Debugging integration failures without delivery history requires checking external service logs, gateway logs, and database state manually
- **Rejected**: Delivery observability is high value for the ops use case; 7-day retention with a 4KB body cap bounds the storage cost

## References

- [F057: Inbound Webhooks](../features/f057-inbound-webhooks.md)
- [ADR-011: API Token Auth for Agents](011-api-token-auth-design.md) — SHA-256 prefix-hash pattern reused here
- [ADR-010: JSONB Storage for GenUI Components](010-genui-jsonb-components.md) — ComponentMessage format used by formatters
