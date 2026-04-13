# Feature: Pre-Launch Hardening (Reliability & Security)

**ID**: F061 | **Status**: ✅ Done | **Priority**: P1 | **Size**: L

> **Follow-up (2026-04-13)**: The HIGH-1 latent nonce-dedup bug documented in
> the F061 review was closed by **F062 Message Nonce Idempotency**. The
> OpenClaw plugin outbound path is now safe to retry provided the same nonce
> is reused on every attempt — see
> [docs/features/f062-message-nonce-idempotency.md](./f062-message-nonce-idempotency.md).

## What

A pre-launch hardening pass across Commune gateway, web client, and the OpenClaw Commune channel plugin. Six verified work items, grouped into three themes — reliability of real-time message delivery, WebSocket abuse containment, and OpenClaw plugin hardening — that close the concrete gaps a read-only audit surfaced before the platform is used in earnest by the startup.

## Why

Commune is about to become the real-time communication platform for a small trusted deployment: two humans plus OpenClaw agents on one startup server, with other trusted people running their own separate servers. The threat model is **agent misbehavior, accidental data loss, and 2am footguns** — not public abuse — so this feature is scoped narrowly at the top hardening items with the highest leverage-per-hour and deliberately avoids over-engineering.

- **Reliability**: Every real-time write path publishes events via `publishXEvent(...).catch((error) => log.error(...))` — one Redis blip and the event is gone (see `apps/gateway/src/modules/messages/routes.ts:99-109`). Both the web client (`apps/web/src/stores/websocket.ts:115-127`) and the OpenClaw plugin (`openclaw-commune/src/gateway.ts:115-127`) reconnect with zero backfill, so any message published during the drop is permanently invisible without a page reload. At the current deployment scale this is survivable but embarrassing; post-launch it is a data-integrity blocker.
- **Security**: Core auth, RBAC, CSRF, and input validation are solid. The gaps are edge-case footguns: no per-connection WebSocket rate limit means a runaway agent loop can flood Redis; WebSocket upgrade requests with missing `Origin` header are allowed through (`apps/gateway/src/index.ts:400-406`); and the file serving route trusts user-provided `contentType` for inline rendering, which turns any stored SVG into a stored-XSS primitive.
- **OpenClaw plugin**: `openclaw-commune/src/outbound.ts` pipes every agent send straight to the Commune HTTP API with no throttle and no retry safety — an agent bug becomes a DoS against the very server it runs on. The media-fetch path validates the initial URL but follows HTTP redirects with default `fetch` behavior, re-opening the SSRF surface `validateUrl` was built to close.

All six items ship together as one feature because they share context (one scoping decision, one "do not touch GenUI" constraint, one pre-launch deadline).

## Acceptance Criteria

### Theme A — Reliability

- [x] A `publishWithRetry` helper exists in `apps/gateway/src/platform/pubsub.ts` that retries an inner publish up to 3 times with exponential backoff (baseDelayMs=50, capped so total wait ≤ 500ms) and logs each attempt + final give-up with a caller-supplied label
- [x] Every non-ephemeral publish call site in `apps/gateway/src/modules/` is updated to route through `publishWithRetry` — 23 fire-and-forget sites wired (messages, channels, pins, WS message/pin/reaction handlers). DMs/threads/roles/voice/audit already use `await` and propagate errors, so they are out of scope
- [x] Ephemeral publishes (`typing:*`, `presence:*`) are explicitly not wrapped — losing those is cheaper than retrying
- [x] When the web client reconnects its WebSocket, it calls `GET /channels/:channelId/messages?after=<lastSeenMessageId>` for each currently-open channel via the existing Hono RPC client and applies the returned messages through the same reducer used for live events, with de-dup against already-stored IDs
- [x] Same backfill behavior is implemented in `openclaw-commune/src/gateway.ts` on reconnect, keyed on per-account `lastSeenByChannel` state, with an upper bound of 500 messages or 1 hour per channel before falling back to a single log warning

### Theme B — Security & abuse containment

- [x] `apps/gateway/src/ws/rate-limiter.ts` + `websocket-handler.ts` apply a per-connection sliding-window rate limit: soft bucket (20/s) for `typing:*` and `presence:*` drops silently and logs at `debug`; hard bucket (10/s) for everything else emits an error frame and closes the connection with code 1008 after 5 violations within 30s
- [x] `apps/gateway/src/index.ts` rejects WebSocket upgrade requests when the `Origin` header is missing, returning 403 (changed condition to `if (!origin)` → deny)
- [x] `apps/gateway/src/modules/files/routes.ts` serving path forces `Content-Disposition: attachment` + `Content-Type: application/octet-stream` + `X-Content-Type-Options: nosniff` + `Content-Security-Policy: default-src 'none'` for any MIME type outside the allowlist (`image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/avif`); SVG, HTML, PDFs, documents, and archives all download rather than render. Filenames are sanitized against path-traversal / header-injection
- [x] Existing avatar / server-icon / message-attachment rendering paths verified to keep working — avatar route is a separate module (`modules/avatars/routes.ts`) and is not affected; attachment renderer uses explicit `<img src={url}>` with server-controlled MIME types

### Theme C — OpenClaw plugin hardening

- [x] `openclaw-commune/src/send-queue.ts` implements a per-account token-bucket queue: 10 msgs/sec sustained, burst of 20. Queue overflow (>100 pending) rejects synchronously with `OutboundQueueOverflowError`; no unbounded buffering
- [x] Every outbound message carries a nonce: caller-supplied if present, else `crypto.randomUUID()`-generated (`ensureNonce` helper in `outbound.ts`). Inline comment explains this is the idempotency contract for future retry logic
- [x] Every `fetch()` of a caller-supplied URL in the plugin goes through `safeFetch` in `openclaw-commune/src/runtime.ts`, which passes `redirect: "manual"`, re-runs `validateUrl` on each `Location` header up to 3 hops, and throws `BlockedRedirectError` / `TooManyRedirectsError` on violation. Applied to `channel.ts` `sendMedia` and `tools/commune-audio.ts` upload paths
- [x] Rate-limit defaults are exposed via the existing `config.ts` schema (new `rateLimit.outbound` section with `sustainedPerSecond`/`burst`/`maxQueue`, hand-rolled validator to match the existing config style) so they can be tuned without a code change

### Cross-cutting

- [x] No changes to GenUI, artifact, or streaming-block creation code. Verified read-only: `apps/web/src/components/` (block renderers), `apps/gateway/src/modules/artifacts/`, and `openclaw-commune/src/{artifacts,effects,streaming}.ts` (confirmed via `git status`)
- [x] `pnpm test` passes across all three surfaces: gateway 883/883 unit tests, openclaw-commune 233/233, web 974/974
- [x] `scripts/validate-route-security.ts` green (182 routes, 182 policies); gateway lint 0 errors (pre-existing warnings unchanged)
- [x] New tests co-located with each piece: publish-retry (5), rate-limiter (23), file-serving (14), web websocket store (19), plugin gateway reconnect (7), plugin send-queue (8), plugin safe-fetch (9), plugin config (6) — **91 new tests total**
- [x] Manual verification procedure in the plan is executed and logged in the plan's Execution Log (Session 2 — 6/9 steps verified live, 3 deferred to operator, 1 unplanned L025 cursor edge case found and fixed)

## Technical Approach

### Components Affected

| Component                   | Change | Details                                                                           |
| --------------------------- | ------ | --------------------------------------------------------------------------------- |
| apps/gateway (platform)     | Modify | New `publishWithRetry` helper in `src/platform/pubsub.ts`                         |
| apps/gateway (modules)      | Modify | Replace `.catch(log.error)` publish pattern at ~7 call sites                      |
| apps/gateway (ws)           | Modify | Per-connection rate limiter in `src/ws/websocket-handler.ts`                      |
| apps/gateway (index)        | Modify | Null-origin WS upgrade rejection in `src/index.ts:400-406`                        |
| apps/gateway (files module) | Modify | Content-disposition hardening in `src/modules/files/routes.ts`                    |
| apps/web                    | Modify | `src/stores/websocket.ts` backfill on reconnect                                   |
| openclaw-commune            | Modify | Outbound token-bucket, idempotency nonce, redirect-safe media, reconnect backfill |

### Interface Contract

```typescript
// apps/gateway/src/platform/pubsub.ts — new export
export async function publishWithRetry<T>(
  publish: () => Promise<T>,
  options: { maxAttempts?: number; baseDelayMs?: number; label: string },
): Promise<T | null>;

// openclaw-commune/src/config.ts — added to ChannelConfig schema
interface CommuneChannelConfig {
  // ... existing fields
  rateLimit?: {
    outbound?: {
      sustainedPerSecond?: number; // default 10
      burst?: number; // default 20
      maxQueue?: number; // default 100
    };
  };
}
```

### Data Changes

**None.** No migrations, no schema changes. The backfill implementation reuses the existing `GET /channels/:channelId/messages?after=...` cursor route and whatever monotonic ordering key (`id` or `createdAt`) it already accepts.

**Open question (carried into the plan)**: Confirm during Phase 0 whether the existing `after` cursor is lossless under rapid-fire writes. If microsecond-precision timestamps round-trip cleanly (L025 applies), no change is needed; if we find a lossy case, add a secondary cursor in a follow-up ticket, not here.

## Test Cases

### Functional

| Scenario                    | Given                                          | When                                 | Then                                                                          |
| --------------------------- | ---------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------------------- |
| Publish retry happy path    | Redis publish transiently fails twice          | Route handler calls publishWithRetry | Final attempt succeeds, 2 retry log lines, no error surfaced                  |
| Publish retry give-up       | Redis publish fails all 3 times                | Route handler calls publishWithRetry | Returns `null`, logs final error with label and message payload id            |
| Reconnect backfill (web)    | Client sees 3 new messages while offline       | WebSocket reopens                    | Store contains all 3 messages, each exactly once                              |
| Reconnect backfill (plugin) | Plugin drops for 30s, 5 msgs published         | `scheduleReconnect` fires            | `onMessage` receives all 5 normalized events before next live event           |
| Huge gap bail-out           | Plugin offline long enough that gap > 500 msgs | Plugin reconnects                    | Single log warning, no backfill attempted, live events resume                 |
| WS soft throttle            | Client sends 50 `typing:start` in 100ms        | Handler dispatches                   | Only ~20 dispatched, remainder dropped, connection stays open                 |
| WS hard throttle + close    | Client sends 20 `message:*` in 1s via WS       | Handler dispatches                   | Error frame sent on overflow, connection closes with 1008 after 5 violations  |
| File serving — safe image   | PNG uploaded, URL fetched                      | Browser requests the file            | Inline render, `Content-Type: image/png`                                      |
| File serving — SVG          | SVG uploaded, URL fetched                      | Browser requests the file            | Forces attachment download, `Content-Disposition: attachment`, no script exec |
| Plugin outbound burst       | 30 sendText calls in 100ms                     | Token-bucket queue processes         | 20 go out immediately, remaining 10 trickle at 10/s, none dropped             |
| Plugin outbound overflow    | 200 sendText calls queued                      | 101st call attempts to enqueue       | Synchronous rejection with overflow error                                     |
| Plugin redirect SSRF        | media URL redirects to 127.0.0.1               | `sendMedia` follows manual redirect  | Rejected by `validateUrl`, error surfaced to agent                            |

### Integration

| Scenario                                   | Services Involved              | Assertion                                                                     |
| ------------------------------------------ | ------------------------------ | ----------------------------------------------------------------------------- |
| End-to-end reconnect backfill              | gateway, web, Postgres         | Message created while client offline appears after reconnect without reload   |
| Retry wrap + subscriber consumption        | gateway, Redis subscriber      | Transient Redis failure → second attempt succeeds → subscriber receives event |
| Plugin outbound queue under sustained load | openclaw-commune, gateway REST | Over 60s, no > 20 sends land in any 1s bucket                                 |

### Security

| Scenario                       | Attack Vector                         | Expected Response                            |
| ------------------------------ | ------------------------------------- | -------------------------------------------- |
| Missing Origin on WS upgrade   | `curl --upgrade` with no Origin       | 403                                          |
| Bogus Origin on WS upgrade     | Origin set to `https://evil.com`      | 403                                          |
| WS message flood from one conn | 100 `message:*` in 1s                 | Connection closed with 1008                  |
| Stored SVG XSS                 | Upload SVG with `<script>`            | File downloads as attachment, never executes |
| Plugin SSRF via redirect       | Caller-supplied URL → 302 → 127.0.0.1 | `validateUrl` rejects the redirect target    |

### Performance

N/A for this feature — the only new hot path is the publish-retry wrapper, and its cost is negligible on the happy path (single `await` + label lookup).

## Dependencies

- **Requires**: F004c (WebSocket store with auto-reconnect — we extend its reconnect hook), F045 (Native Agent Integration — OpenClaw plugin exists), F057 (Inbound Webhooks — CSRF exempt path already correctly scoped)
- **Blocks**: Public-launch readiness and any follow-up work on the outbox pattern

## ADR References

None required. This feature implements hardening against patterns that existing ADRs already implicitly assume (ADR-011 token auth, architecture docs on pub/sub). If during implementation we decide we need a persistent outbox, that will be a separate feature with its own ADR.

## Open Questions

- [ ] Does the existing `GET /channels/:channelId/messages?after=...` cursor preserve strict ordering under rapid-fire writes? Verify before implementing backfill (Phase 0 step).
- [ ] Are there other publish sites outside `src/modules/` that also use the `.catch(log.error)` pattern (e.g., voice state, presence lifecycle)? Grep before Phase 1.
- [ ] Should the WS rate-limit thresholds (20/10/5/30s) be per-user aggregates across connections, or strictly per-connection? Default is per-connection; revisit if we see bypass via multi-tab flood.
