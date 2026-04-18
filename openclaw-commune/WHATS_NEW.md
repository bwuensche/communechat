# What's New — `@commune/openclaw-plugin`

Operator-facing changelog for the OpenClaw Commune channel plugin.

**Audience**: operators running an OpenClaw host with `@commune/openclaw-plugin` installed — whether via `openclaw plugins install @commune/openclaw-plugin` from the npm registry or via a local checkout of `openclaw-commune/`.

**For plugin developers** (people editing this plugin's source), the authoritative specs are in the `better-chat` repo at `docs/features/fXXX-*.md`. This file summarises the same changes in operator-oriented language.

## How to use this file

- Entries are ordered newest → oldest.
- Each entry declares **Operator action**: `none` / `optional` / `required`. Entries marked `none` deploy cleanly on top of any prior config.
- Each entry also declares **Config changes**: `none` / new optional field / new required field / breaking. Scan for this line if you only care about "what config do I need to touch?".
- Deep-dive walkthroughs for the F061 + F062 feature wave live at [`docs/operator-f061-changes.md`](./docs/operator-f061-changes.md) — this file is the quick index; the companion doc is the long-form reference.
- Full config reference (every plugin config option, not just recent changes) lives at [`docs/configuration.md`](./docs/configuration.md).
- Cross-referenced Commune gateway feature specs live in the `better-chat` repo under `docs/features/fXXX-*.md`.

## Config schema additions since F059

Quick reference for operators reviewing their `~/.openclaw/openclaw.json` before an upgrade:

| When shipped | Field                                                    | Required? | Default | Purpose                                                                                                                                        |
| ------------ | -------------------------------------------------------- | --------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| F061         | `channels.commune.rateLimit.outbound.sustainedPerSecond` | optional  | `10`    | Token-bucket refill rate per account for outbound sends                                                                                        |
| F061         | `channels.commune.rateLimit.outbound.burst`              | optional  | `20`    | Token-bucket burst capacity per account                                                                                                        |
| F061         | `channels.commune.rateLimit.outbound.maxQueue`           | optional  | `100`   | Pending-send cap before `OutboundQueueOverflowError` fires synchronously                                                                       |
| F063         | `plugins.entries.commune.config.enableArtifactEditing`   | optional  | `false` | Register `commune_update_artifact` so bot agents can edit existing artifacts. Requires the bot's role to hold the `EDIT_ARTIFACTS` permission. |

Nothing else on the plugin side. F060 added **API token scopes and REST routes** on the Commune gateway, not plugin config — see the F060 entry below for the operator impact. F062 + the outbound retry added no plugin config — they use sensible hardcoded defaults.

---

## 2026-04-18 — F065 Agent–category bindings & category-scoped artifacts

**Headline**: The Commune gateway's F065 release widens artifact scope (server / channel / **category**) and adds category as a valid `BindingTargetType` for agent bindings. The plugin's `commune_upload_artifact` and `commune_list_artifacts` tools gain an optional `categoryId` on top of the existing `channelId`. Supplying both is rejected client-side (defense in depth; the gateway's `artifacts_scope_exclusive` DB CHECK is the final guard). As a side effect of relaxing `target.channelId` from required to optional, operators can now create server-wide artifacts through the tool — previously blocked by the plugin's input schema, never by the gateway.

**Operator action**: `none`. No config changes, no new permissions, no new scopes.

**Config changes**: `none`.

**Minimum Commune gateway**: a build containing migration `0049_f065_agent_categories.sql`. Older gateways reject `categoryId` in bodies / query params with 400.

**What changed in the plugin**:

- `openclaw-commune/src/types/plugin-sdk.ts` — `Artifact`, `ArtifactSummary`, `CreateArtifactOptions`, `UploadArtifactFileOptions`, `ListArtifactsOptions`, and the three `artifact:*` WS event types gain an optional `categoryId`. `CreateArtifactOptions.channelId` relaxed from required → optional (source-compatible).
- `openclaw-commune/src/artifacts.ts` — `createArtifact`, `uploadArtifactFile`, `listArtifacts` accept `categoryId`, forward it to the gateway, and mirror the mutual-exclusion rule client-side.
- `openclaw-commune/src/tools/commune-artifacts.ts` — `target` schema now takes `{ serverId, channelId?, categoryId? }`. Mutual-exclusion enforced at tool entry.
- `openclaw-commune/src/tools/commune-list-artifacts.ts` — adds `categoryId` filter + projects `categoryId` into every result row.
- Tests updated/added: `tests/artifacts.test.ts` (+9 cases), `tests/commune-upload-artifact.test.ts` (+4 cases), `tests/commune-list-artifacts.test.ts` (new, 5 cases). Total: 404/404 green.

**What did NOT change**:

- ACP routing (`openclaw.json` `bindings[]`, `peer.kind`) — unchanged. The plugin still does not consult Commune's native binding API; category bindings created via the gateway do not alter how the plugin routes inbound messages. Migrating to native bindings remains a future release (see the F060 entry below).
- `enableArtifactEditing` flow, `commune_update_artifact`, rate-limiter defaults, forward-auth — all unchanged.

**Rollback**: safe in both directions. Downgrading the plugin while the gateway retains category scope is fine (the plugin just stops forwarding `categoryId`). Upgrading the plugin while an older gateway rejects `categoryId` produces a clean 400 on category-scoped calls; every other code path is unaffected.

**Details**: see `docs/operator-f065-changes.md` in this plugin, `docs/features/f065-agent-category-bindings.md` and `docs/handoffs/F065-downstream.md` in the `better-chat` repo.

---

## 2026-04-17 — F064 Artifact file-upload input

**Headline**: The `commune_upload_artifact` tool now accepts a binary file via an optional `file` input (`{ mimeType, base64EncodedContent, filename }`). Agents can create image artifacts and upload pre-existing markdown/html/json/text files without hand-crafting base64 into the `content` string. Existing callers passing `content` + `contentType` keep working unchanged.

**Operator action**: `none`. Same config, same permission, same tool name. The plugin reuses the existing `enableArtifacts` flag and the bot's existing `UPLOAD_ARTIFACTS` permission.

**Config changes**: `none`.

**Minimum Commune gateway**: a build containing the F064 multipart upload endpoint (`POST /api/v1/artifacts/upload`). Older gateways return 404 for the new path; the plugin's inline-content path still works against them, so a mixed rollout only means file-upload attempts fail with a 404 error.

**What changed in the plugin**:

- `openclaw-commune/src/artifacts.ts` — new `uploadArtifactFile(runtime, options)` helper POSTs `multipart/form-data` to `/api/v1/artifacts/upload` via `runtime.http.upload`. Pre-validates MIME + decoded size client-side so unsupported/oversized inputs fail fast. New `ArtifactTooLargeError` class maps to the gateway's 413 `TOO_LARGE` response (distinct from the existing 400 `CONTENT_TOO_LARGE`).
- `openclaw-commune/src/tools/commune-artifacts.ts` — tool schema gains an optional `file` input. `content` / `contentType` are now optional; exactly one of (`content` + `contentType`) or (`file`) must be present. Typed errors (`ArtifactUnsupportedTypeError`, `ArtifactTooLargeError`, `ArtifactForbiddenError`, `ArtifactRateLimitedError`) surface as agent-friendly text results.
- `openclaw-commune/src/types/plugin-sdk.ts` — local mirror of `SUPPORTED_UPLOAD_MIME_TYPES` and `inferArtifactTypeFromMime` (kept standalone per the plugin's "do not import `@commune/types`" contract — see `meta-version.ts`).

**MIME allowlist** (must match exactly; checked client-side before the network call):

`text/markdown`, `text/html`, `application/json`, `text/plain`, `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/svg+xml`.

**Rollback**: safe in both directions. Downgrading the plugin while the gateway keeps the upload endpoint is fine (the endpoint just stops being used from this plugin). Upgrading the plugin while an older gateway lacks the endpoint produces a clean 404 for file-mode calls; inline-content calls are unaffected.

**Details**: see `docs/handoffs/F064-downstream.md` and `docs/handoffs/F064-openclaw-admin.md` in the `better-chat` repo.

---

## 2026-04-15 — F063 Artifact editing support (opt-in)

**Headline**: Bot agents can now edit existing artifacts via a new `commune_update_artifact` tool, guarded by optimistic concurrency and the existing F063 soft-lock. Default off — operators opt in deliberately because it also requires granting the `EDIT_ARTIFACTS` permission to the bot's role on the target server.

**Operator action**: `required` if you want bots to edit artifacts — two steps:

1. Set `plugins.entries.commune.config.enableArtifactEditing: true` in `~/.openclaw/openclaw.json`.
2. In Commune's admin UI, grant the **EDIT_ARTIFACTS** permission bit to the bot's role on every server where bot editing should be allowed.

Without step 2 the tool is still registered but every save returns a clean `FORBIDDEN` error envelope. The plugin logs a warning at startup as a reminder.

**Config changes**: one new **optional** boolean under `plugins.entries.commune.config`:

```json
{
  "plugins": {
    "entries": {
      "commune": {
        "config": {
          "enableArtifactEditing": false
        }
      }
    }
  }
}
```

**Minimum Commune gateway**: a build containing the F063 hardening patch (transactional save + `baseVersion` optimistic concurrency + `LOCK_EXPIRING` 409). If you run the bundled deploy pipeline, this lands automatically.

**New agent tool**:

- `commune_update_artifact(artifactId, changes, baseVersion?, saveNonce?)` — updates an existing artifact. `changes` may set any combination of `title`, `summary`, `content`, `metadata`, `pinned`. `baseVersion` should be the last-observed `updatedAt` from a read — if another editor saved since, the gateway returns `VERSION_CONFLICT` and the bot can re-read + retry. `saveNonce` is auto-generated; callers rarely need to pass it.

**Error codes the tool can return** (structured JSON, not plain text):

| `code`              | Meaning                                                       |
| ------------------- | ------------------------------------------------------------- |
| `VERSION_CONFLICT`  | Another editor saved since your last read — re-read and retry |
| `LOCK_HELD`         | A human editor is actively editing — back off                 |
| `LOCK_EXPIRING`     | Lock has < 30 s remaining — retry shortly                     |
| `CONTENT_TOO_LARGE` | Payload exceeds 5 MB                                          |
| `FORBIDDEN`         | Bot's role lacks `EDIT_ARTIFACTS`                             |
| `RATE_LIMITED`      | Save rate-limit bucket exhausted                              |

**What changed in the plugin**:

- `openclaw-commune/src/artifacts.ts` — `updateArtifact` helper rewritten to send `saveNonce` + optional `baseVersion`, wrap the PUT in `sendWithRetry`, and decode 4xx bodies into typed error classes (`ArtifactLockHeldError`, `ArtifactVersionConflictError`, `ArtifactLockExpiringError`, …). Exports an `ArtifactApiError` base class so callers can `instanceof` once.
- `openclaw-commune/src/tools/commune-update-artifact.ts` — new agent tool with TypeBox schema, pre-request 5 MB cap, and structured JSON success/error envelopes.
- `openclaw-commune/src/tools/index.ts` — flag-gated registration behind `enableArtifactEditing`, with startup warn log about `EDIT_ARTIFACTS`.
- `openclaw-commune/src/artifact-events.ts` — new module-level event bus that subscribes to `artifact:lock_acquired` / `artifact:lock_released` / `artifact:updated` WS events and maintains an advisory lock cache.
- `openclaw-commune/src/inbound.ts` — adds `tryNormalizeArtifactEvent` to recognize the three F063 event types.
- `openclaw-commune/src/gateway.ts` — routes recognized artifact events through the new bus before falling through to the existing message-event path.
- `openclaw-commune/src/config.ts` + `openclaw.plugin.json` — `enableArtifactEditing` config flag + manifest schema + UI hint.

**Rollback**:

- Rolling back this plugin while Commune gateway stays at F063 is safe.
- Rolling back Commune gateway below the F063 hardening patch while this plugin stays enabled is unsafe — the plugin will send `baseVersion` fields the older gateway doesn't recognize. Roll back the plugin first.

**Details**: see the master hardening plan at [`docs/plans/F063-hardening.md`](../docs/plans/F063-hardening.md) in the `better-chat` repo and the F063 feature spec at [`docs/features/f063-artifact-editor.md`](../docs/features/f063-artifact-editor.md).

---

## 2026-04-13 — Outbound retry (unblocked by Commune F062)

**Headline**: The plugin now retries transient outbound failures (5xx, 429, network errors) up to 3 times with exponential backoff, reusing the same nonce across attempts. Safe because the Commune gateway now dedupes retried POSTs server-side (F062) — a duplicate POST returns the original row with 201 instead of inserting a second copy.

**Operator action**: `none` if you're running a Commune gateway build that contains F062. `required` read-below if your Commune gateway is older.

**Config changes**: `none`. Retry uses hardcoded defaults (`maxAttempts: 3`, `baseDelayMs: 200`, `maxDelayMs: 2000`). If you need to tune these, they're constants in `openclaw-commune/src/send-retry.ts` — open an issue if you need them exposed as config.

**Minimum Commune gateway**: a build containing the `message_nonces` table (migration `0046_message_nonce_dedup.sql`). Older gateways will silently double-post on every retry because the dedup table doesn't exist. **Before upgrading this plugin to a version with outbound retry, confirm your Commune gateway has F062 deployed.** If you run the bundled deploy pipeline in the infrastructure repo, F062 lands automatically via the `commune-migrate` image — no manual step needed.

**What changed in the plugin**:

- `openclaw-commune/src/send-retry.ts` — new `sendWithRetry(operation, options)` helper wraps the HTTP call in `doSendText` with bounded exponential backoff (defaults: 3 attempts total, 200 ms → 400 ms delays, 2000 ms max).
- `openclaw-commune/src/outbound.ts` — `ensureNonce` runs **once** outside the retry loop, guaranteeing every retry attempt carries the same nonce (this is the F062 idempotency contract — changing this invariant re-opens the double-post window).
- `openclaw-commune/src/runtime.ts` — `httpError(...)` now returns an `HttpStatusError` class instance exposing `.status` so the retry helper can classify errors without fragile message parsing.

**Retry classification**:

| Error                                                                                                              | Retryable?                                             |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| 5xx HTTP response                                                                                                  | yes                                                    |
| 429 Too Many Requests                                                                                              | yes                                                    |
| `AbortError` (fetch timeout)                                                                                       | yes                                                    |
| Bun/Node `TypeError("fetch failed")`                                                                               | yes                                                    |
| `ECONNREFUSED` / `ECONNRESET` / `ETIMEDOUT` / `ENOTFOUND` / `EHOSTUNREACH` / `ENETUNREACH` / `EPIPE` / `EAI_AGAIN` | yes                                                    |
| 4xx (except 429)                                                                                                   | no (client error, fail fast)                           |
| Plain `Error` with no classification signal                                                                        | no (conservative — unknown errors are treated as bugs) |

**What you'll see in logs**:

- No new log lines at info level. Retry attempts happen silently.
- On final give-up: the same `HttpStatusError` the caller would have seen pre-retry, just after 3 attempts instead of 1.
- Agent-visible errors are unchanged — the plugin still surfaces the same errors to the agent, retries just happen beneath.

**Rollback**:

- Rolling back this plugin to a pre-retry version while the Commune gateway stays at F062 is always safe.
- Rolling back the Commune gateway below F062 while this plugin stays at the retry version is **unsafe** — retries will double-post because the dedup table disappears. Safe rollback order: plugin first, then gateway.

**Details**: see the `ensureNonce` comment in `src/outbound.ts`, the `sendWithRetry` JSDoc in `src/send-retry.ts`, and the F062 spec at [`docs/features/f062-message-nonce-idempotency.md`](../docs/features/f062-message-nonce-idempotency.md) in the `better-chat` repo.

---

## 2026-04-13 — F061 Pre-Launch Hardening

**Headline**: Reliability + security hardening across the plugin's outbound path, reconnect flow, and SSRF defenses. No external contract changes — every change is either invisible (existing callers keep working) or an opt-in config knob.

**Operator action**: `none` required. `optional` if your workload bursts more than 20 outbound sends back-to-back — tune `channels.commune.rateLimit.outbound` per the Configuration doc.

**Config changes**: one new **optional** section under `channels.commune`:

```json
{
  "channels": {
    "commune": {
      "rateLimit": {
        "outbound": {
          "sustainedPerSecond": 10,
          "burst": 20,
          "maxQueue": 100
        }
      }
    }
  }
}
```

Defaults apply automatically — omit the `rateLimit` block entirely for the normal case. Each field is a positive integer; the plugin's `safeParseCommuneChannelConfig` rejects negative values, zero, non-integers, and non-object shapes at config parse time. See [`docs/configuration.md`](./docs/configuration.md#outbound-rate-limit-f061) for tuning guidance.

**What changed**:

- **Outbound token bucket** — new `openclaw-commune/src/send-queue.ts` paces outbound sends per account. Defaults: 10 msgs/sec sustained, burst of 20, max 100 pending before synchronous `OutboundQueueOverflowError`. Runaway agent loops can no longer flood the Commune gateway. Tunable via `channels.commune.rateLimit.outbound` (`sustainedPerSecond` / `burst` / `maxQueue`) — see [`docs/configuration.md`](./docs/configuration.md) for the full schema.
- **Idempotency nonce on every send** — `ensureNonce` in `src/outbound.ts` auto-generates a UUID v4 nonce on every outbound message unless the caller supplied one. Required for future retry logic to be safe (delivered in the 2026-04-13 follow-up above).
- **Redirect-safe media fetch** — `openclaw-commune/src/runtime.ts` exports a new `safeFetch` helper that forces `redirect: "manual"` and re-runs `validateUrl` on every `Location` header up to 3 hops. Closes the SSRF-via-redirect gap: a public URL that 302s to `http://127.0.0.1/` is now rejected with `BlockedRedirectError` instead of leaking internal services. Applied in `channel.ts:sendMedia` and `tools/commune-audio.ts`.
- **WebSocket reconnect backfill** — `openclaw-commune/src/gateway.ts` tracks per-account `lastSeenByChannel` cursor state. On reconnect, the plugin fetches any missed messages via `GET /api/v1/channels/:id/messages?after=<lastSeenId>` — the same cursor the web client uses — and feeds them through the normal inbound handler. Capped at 500 messages or 1 hour per channel. Agents no longer miss events during WS drops.
- **Approval-native target normalization** — `openclaw-commune/src/approval-native.ts` now normalizes bare-UUID `turnSourceTo` values into `channel:<id>` to match the contract the outbound adapter expects. Prevents approval messages from dispatching to the wrong target if OpenClaw core ever emits an unprefixed channel id.
- **`resolveTarget` on the outbound adapter** — new method in `channel.ts` returns `{ ok: true, to: string } | { ok: false, error: Error }`, giving the OpenClaw core runtime a structured pre-validator for agent-supplied targets. Rejects unknown prefixes and empty ids early instead of letting them fall through `parseTarget`'s lenient defaults.
- **Content-type safety on file serving** (Commune gateway side, included in this feature wave) — the Commune gateway now forces `Content-Disposition: attachment` for any uploaded file whose MIME type is not in the `png/jpeg/gif/webp/avif` allowlist. SVG, HTML, PDFs, documents, and archives all download rather than render. If your Commune UI ever relied on SVGs rendering inline from uploaded attachments, that behavior is gone.
- **WebSocket rate limit + null-Origin rejection** (Commune gateway side) — the gateway's `/ws` endpoint rejects upgrades with a missing `Origin` header and applies a per-connection sliding-window rate limit (20/s soft for typing/presence, 10/s hard for writes, close with code 1008 after 5 hard-bucket violations in 30 s). If your deployment used Origin-less health checks against `/ws`, they'll start receiving 403s after the Commune gateway upgrade — add an `Origin` header to the probe.

**New error classes / log signals the operator should know**:

- `OutboundQueueOverflowError` — plugin threw this synchronously because the outbound queue exceeded 100 pending. Almost always a runaway agent loop; find the agent bug, don't just raise `maxQueue`.
- `BlockedRedirectError` — plugin refused to follow a redirect whose target resolves to a loopback / RFC-1918 / link-local / 0.0.0.0 address. Almost always a real SSRF attempt worth investigating.
- `TooManyRedirectsError` — plugin hit the 3-hop redirect cap. Legit shortener chains resolve in ≤ 2 hops; anything more is suspicious.
- Gateway-side log line `WebSocket rate limit violation` / `Closing WebSocket due to sustained rate-limit violations` (code 1008) — usually client-side runaway loops.
- Gateway-side log line `WebSocket connection rejected: missing origin header` — non-browser clients that don't set Origin.

**Details**: full walkthrough with compatibility matrix, optional tuning, and rollout checklist lives at [`docs/operator-f061-changes.md`](./docs/operator-f061-changes.md). Companion Commune gateway feature spec at [`docs/features/f061-pre-launch-hardening.md`](../docs/features/f061-pre-launch-hardening.md) in the `better-chat` repo.

---

## 2026-04-12 — F060 Agent Governance (server-side)

**Headline**: The Commune gateway landed permission-bit and API-token-scope agent governance. The plugin code itself did not change, but plugin operators who run raw REST automation against Commune for agent management need to reissue those tokens with the new scopes. Agent assignment, member/role/server/audit management, and ownership transfer now route through new server-scoped paths.

**Operator action**: `none` for normal plugin usage — the plugin's chat/runtime bot token keeps working unchanged on message, DM, thread, and reaction routes. `required` IF you also run automation (Ansible roles, scripts, CI jobs) that hits agent-management, member-management, role-management, server-settings, or audit-read endpoints with a raw REST call — those callers need a new token with the F060 scopes.

**Config changes**: `none` on the plugin side. No new fields in `channels.commune`. The change is entirely on the Commune gateway — new permission bits, new API-token scopes, new route paths. The plugin's `COMMUNE_BOT_TOKEN` and `channels.commune.*` config are unaffected.

**What changed on the Commune gateway (summary)**:

- 3 new permission bits in a new "Agents" catalog group: `MANAGE_AGENTS` (bit 25), `ASSIGN_AGENTS` (bit 26), `TRANSFER_AGENT_OWNERSHIP` (bit 27).
- New `agent_bindings` table + CRUD routes at `/api/v1/servers/:serverId/agent-bindings` for binding an agent to a specific channel, thread, or DM target.
- Agent mutation routes moved under server-scope: **`PATCH` / `DELETE /api/v1/agents/:userId` is removed**, replaced with `/api/v1/servers/:serverId/agents/:userId`. This is a **breaking change** on the REST surface — any external tooling that hit the old path returns 404.
- Ownership transfer: `POST /api/v1/servers/:serverId/agents/:userId/transfer` requires `TRANSFER_AGENT_OWNERSHIP` permission.
- 6 new API token scopes: `agents:manage`, `channels:manage`, `roles:manage`, `members:manage`, `server:manage`, `audit:read`. The gateway enforces them via `requireScope()` middleware on every channel/role/server/audit mutation route and every governance route.
- **Relaxed governance at the permission layer**: agent update/delete and server agent settings were owner-only before F060; they now allow any `MANAGE_AGENTS` permission holder. This is a net relaxation for multi-admin servers.
- Governance audit log events for agent mutation, transfer, and binding CRUD are emitted automatically.
- Migration `0044_agent_governance` runs via `commune-migrate` on gateway deploy — no plugin-side action.

**Operator impact on the plugin's bot token**:

- The plugin's `COMMUNE_BOT_TOKEN` (the one in `channels.commune.accounts.<id>.token`) carries chat/runtime scopes like `messages:send`, `messages:read`, `channels:read`, `ws:connect`. F060 does **not** gate those routes — your plugin bot token keeps working for all normal plugin functionality (send/receive messages, DMs, threads, reactions, pins, artifacts, effects, voice stubs).
- F060 only adds scope enforcement on the new governance / admin / channel-mutation routes. If your bot token was created before F060 and only has chat scopes, it will return `INSUFFICIENT_SCOPE` (403) on the new governance routes — which is fine because the plugin doesn't call them today.
- **Keep the plugin bot token separate from any governance token.** Do not append `agents:manage` / `server:manage` / etc. to your plugin bot token just because you happen to have an admin account. A compromised plugin bot token shouldn't be able to escalate into server management.

**New capabilities the plugin could consume (but doesn't yet)**:

- Native agent-to-conversation binding via `POST /api/v1/servers/:serverId/agent-bindings`. The plugin currently still resolves ACP routing from top-level `bindings[]` in `openclaw.json`, NOT from Commune's native binding API. Migrating to the native API would let you manage bindings from the Commune admin UI instead of by editing `openclaw.json`. Tracked as a future plugin release.
- Direct agent membership add/remove, role assignment, and ownership transfer via the new server-scoped routes. The plugin does not call any of these today; if you want automated agent provisioning you still handle it outside the plugin.

**Operator actions (only if your automation uses Commune governance endpoints)**:

1. **Reissue any pre-F060 API token** that needs the new governance, admin, or mutation routes. Pre-F060 tokens only carry the legacy chat/runtime scopes and fail with `INSUFFICIENT_SCOPE` on the new protected routes.
2. **Update any hardcoded REST paths** from the old `/api/v1/agents/:userId` to the new `/api/v1/servers/:serverId/agents/:userId`. Same for any shell-script or Ansible task that curls those endpoints. The old path returns 404.
3. **Monitor the new F060 metrics** (server-side, on the Commune gateway): `CommuneAgentOwnershipTransfer`, `CommuneGovernanceScopeFailures`, `CommuneGovernancePermissionDenied`, `CommuneAgentBindingChurn`. Spike in `CommuneGovernanceScopeFailures` after a rollout usually means a tool is still using a pre-F060 token.

**Companion docs**:

- Commune server-side operator view of the same change: [`infrastructure/docs/openclaw-commune-api-handoff.md`](../../infrastructure/docs/openclaw-commune-api-handoff.md) (if you have a checkout of the sibling infrastructure repo)
- Full F060 spec: [`docs/features/f060-agent-governance-apis.md`](../docs/features/f060-agent-governance-apis.md) in the `better-chat` repo

---

## Earlier

For plugin or gateway changes prior to F060, read the [Commune gateway `WHATS_NEW.md`](../WHATS_NEW.md) in the `better-chat` repo. Going forward, this file is the canonical plugin-operator view (everything that touches `openclaw-commune/` or changes plugin operator obligations) and the gateway `WHATS_NEW.md` remains the canonical record for pure Commune server changes.
