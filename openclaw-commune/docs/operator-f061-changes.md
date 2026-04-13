# Operator Changes — F061 Pre-Launch Hardening

**Audience**: operators running the OpenClaw Commune plugin in production.
**Scope**: what changed in the plugin between "pre-F061" and "F061", and what you need to do when you deploy this version.
**TL;DR**: Deployment is **backwards-compatible**. You do NOT need to update your bot token, your network topology, or your existing config. Two **optional** knobs are available if you want to tune behavior.

---

## What changed, in one paragraph

F061 hardens the plugin's reliability and security without changing its external contract. Outbound sends are now rate-limited per account (10/s sustained, 20 burst, 100 pending — tunable). On WebSocket reconnect, the plugin fetches any messages it missed via the existing `GET /messages?after=…` REST endpoint. Caller-supplied URLs (media, audio) now validate every HTTP redirect hop against the SSRF blocklist. Every outbound message now carries an idempotency nonce. No schema changes, no new dependencies, no new scopes, no new ports.

---

## Compatibility matrix

| Topic                          | Pre-F061             | F061                                              | Your action                                                  |
| ------------------------------ | -------------------- | ------------------------------------------------- | ------------------------------------------------------------ |
| Bot token format (`cmc_…`)     | Same                 | Same                                              | None                                                         |
| Bot token scopes required      | Whatever you had     | **Unchanged** (no new scopes)                     | None                                                         |
| Commune gateway version        | 2026.4.11+           | 2026.4.11+                                        | None                                                         |
| Node / Bun / runtime version   | Same                 | Same                                              | None                                                         |
| Network ports                  | 443 HTTPS + 443 WSS  | 443 HTTPS + 443 WSS                               | None                                                         |
| Reverse proxy / forward-auth   | Supported            | Supported                                         | None                                                         |
| Config schema                  | Existing fields work | One new **optional** field (`rateLimit.outbound`) | Optional — see below                                         |
| Outbound send rate from plugin | Unbounded            | 10/s sustained + 20 burst (tunable)               | Review if your workload bursts >20 sends back-to-back        |
| Reconnect HTTP fan-out         | None                 | Up to 500 msgs × N open channels per reconnect    | Plan for brief HTTP spike after WS drops                     |
| SSRF protection                | Initial URL only     | Initial URL + every redirect hop                  | Some agent URLs that used to "work" may now fail — see below |

---

## Required actions

**None.** If you deploy F061 without touching your config, everything keeps working. Stop reading here unless one of the optional sections below applies to your deployment.

---

## Optional action 1 — tune outbound rate limiting

**Who should read this**: operators whose bot routinely posts more than 20 messages back-to-back (e.g. bulk help pages, per-user status dumps, daily report dumps).

### What the defaults do

```
burst:              20 messages (fire immediately, no delay)
sustainedPerSecond: 10 messages/second (after burst is exhausted)
maxQueue:           100 pending (101st send rejects synchronously)
```

- First 20 messages go out back-to-back
- Messages 21+ trickle out at 10/second
- If more than 100 sends are pending at any moment, new enqueues throw `OutboundQueueOverflowError` — they do NOT silently queue forever

### When to tune

**Raise the burst** if you have a legitimate workflow that sends > 20 messages in a tight loop and the 100ms+ delay between messages 21 and 30 is user-visible. Typical cases: slash-command help pages, paginated list commands that flood N messages.

```json
{
  "channels": {
    "commune": {
      "rateLimit": {
        "outbound": {
          "burst": 50,
          "sustainedPerSecond": 20,
          "maxQueue": 200
        }
      }
    }
  }
}
```

**Lower the rate** if your Commune gateway has aggressive ingress rate limits (e.g. you're running Commune behind a reverse proxy that enforces 5 req/s per token). Set `sustainedPerSecond` below the gateway's limit with headroom for retries.

**Do NOT raise `maxQueue` to "fix" an overflow** — 100 pending sends is already a lot. If you're hitting the overflow, you almost certainly have a runaway agent loop. The synchronous rejection is the intended feedback signal, not a limitation to work around.

### How to observe

Overflow rejections surface in your OpenClaw agent logs as `OutboundQueueOverflowError`. Look for this error before tuning — if you've never seen it, your current defaults are fine.

---

## Optional action 2 — expect a brief HTTP spike on WebSocket reconnects

**Who should read this**: operators on metered or egress-limited networks, or operators running Commune gateway-side rate limits on the HTTP read path.

### What changed

Pre-F061: on reconnect, the plugin silently resumed the live event stream. Any messages published during the WS gap were invisible to the agent until a page reload or a fresh channel join.

F061: on reconnect, the plugin calls `GET /api/v1/channels/:id/messages?after=<lastSeenId>&limit=100` for every channel the plugin observed live events in before the drop. Results are fed back through the normal inbound handler — the agent sees them as if they had arrived live.

### Traffic expectations

- **First connect of a fresh process** → no backfill calls. Backfill only runs on reconnects.
- **Reconnect after a short blip (< 1 hour gap)** → 1 GET per channel the plugin recently observed, paginating up to 500 messages per channel
- **Reconnect after a long blip (> 1 hour gap)** → no backfill; a single `warn` log is emitted per channel and live events resume. This is a hard cap.
- **Reconnect after a gap with > 500 messages per channel** → backfill stops at 500 messages, a single `warn` log is emitted, and live events resume. Another hard cap.

### Upper bound of traffic

For a plugin connected to **N** channels after **M** minutes of downtime, the reconnect HTTP fan-out is at most:

```
min(N_channels, observed_channels) × ceil(min(500, messages_in_gap) / 100) requests
```

So: a plugin observing 20 channels, reconnecting after a 10-minute gap during which 30 messages landed in each channel, fires at most **20 HTTP GETs** on reconnect, each returning ~30 messages in one page.

### Rate-limit side of Commune

These GETs are **authenticated channel reads**. They hit whatever rate limit your Commune gateway has on `GET /channels/:id/messages` for authenticated tokens. If you enforce tight limits on that endpoint, be aware that WS reconnects will now consume those slots. The worst realistic case (a bot connected to 20 channels reconnecting in a tight loop) is bounded by `20 × retry_interval` — the plugin does not reconnect more aggressively than its existing exponential backoff.

### How to disable backfill

There is currently **no config switch to disable reconnect backfill**. It is always on. If disabling it becomes important for your deployment, open an issue — a `channels.commune.reconnectBackfill.enabled: false` flag is a small follow-up.

---

## Optional action 3 — audit agent-supplied URLs for redirect chains

**Who should read this**: operators whose agents legitimately paste short-URLs (`bit.ly`, `t.co`, `lnkd.in`, etc.) as media or audio URLs.

### What changed

Pre-F061: `sendMedia` and `commune_play_sound` validated the initial URL against the SSRF blocklist, then called `fetch(url)` which silently followed any redirect chain — including to `http://127.0.0.1/`.

F061: both paths now use `safeFetch()` from `runtime.ts`, which:

1. Forces `redirect: "manual"` on the initial fetch
2. Re-validates every `Location` header against the SSRF blocklist before following
3. Caps the chain at 3 hops

### Behavior changes you might notice

- **Shortened URLs that ultimately resolve to a public HTTPS target**: still work. Shortener hop → public target is 2 hops, within the 3-hop cap.
- **Shortened URLs that ultimately resolve to a blocked range (loopback, RFC-1918, etc.)**: now fail with `BlockedRedirectError` instead of silently SSRF-ing to the target. This is the intended defense.
- **Long redirect chains (> 3 hops)**: now fail with `TooManyRedirectsError`. If your workflow legitimately depends on a 4+ hop chain, the starting URL is suspicious and should be inspected before relaxing the cap.

### How to test your workflow

Have an agent post a message with each type of URL your deployment commonly uses. If all of them resolve successfully, nothing is blocked. If you see `BlockedRedirectError` in logs on a URL you expected to work, open the short-URL in a browser with devtools network panel open and inspect the redirect chain — you are almost certainly discovering a real SSRF risk, not a false positive.

---

## Rollout checklist

1. **Pull F061** (plugin version bump) and redeploy the OpenClaw gateway with the new extension in place.
2. **No config change required.** The existing `~/.openclaw/openclaw.json` continues to work unchanged.
3. **Restart the plugin** (`openclaw gateway restart` or the equivalent).
4. **Verify health** — check that the WS connection opens normally and that the first few live events flow through:
   - `openclaw channels status` should list `commune` as connected
   - Post a test message from the Commune UI → confirm your agent sees it
5. **(Optional) tune** `rateLimit.outbound` in config if your workload needs >20 back-to-back sends. Restart required.
6. **Watch logs** for the first 24 hours:
   - `OutboundQueueOverflowError` → tune `rateLimit.outbound` OR investigate your agent for a runaway loop
   - `BlockedRedirectError` / `TooManyRedirectsError` → audit the URLs your agents are pasting
   - `Reconnect backfill complete` → informational; confirms reconnect backfill is working as expected
   - `Reconnect backfill skipped — gap exceeds 500 messages` → a rare but expected warning on very long outages
7. **(Optional) rotate the bot token.** F061 does not require it, but you may want to rotate now since the plugin handles tokens more carefully (redirect-safe fetching + idempotency nonce + rate-limit protection) than the previous version.

---

## Rollback plan

If F061 misbehaves in your deployment, downgrade to the previous plugin version. **No database migration is required** and **no config changes need to be rolled back** — all new config fields are optional and are simply ignored by pre-F061 plugin versions. The `nonce` field added to outbound sends is also accepted by pre-F061 Commune gateways (it was already part of the message schema for client-side dedupe).

---

## Escalation

If you hit a bug that isn't covered here:

1. Capture structured logs with the `reconnect backfill`, `rate limit`, `safe fetch`, or `nonce` context keys
2. Note the plugin version, Commune gateway version, and the exact reproduction path
3. Open an issue referencing F061 and include:
   - the Execution Log entry from `docs/plans/F061-pre-launch-hardening.md`
   - the relevant section of this doc
   - your redacted `channels.commune` config (token stripped)

---

## Follow-ups after F061

**F062 Message Nonce Idempotency (shipped 2026-04-13)**: the Commune gateway now dedupes message POSTs by nonce at the database layer. A retried POST that carries the same nonce returns the originally stored message row with 201 instead of creating a duplicate. Coverage: channel messages, DMs, and thread replies.

For plugin operators this means:

- **Outbound retry on transport failure is now safe** — as long as retries reuse the same nonce on every attempt. The plugin's `ensureNonce` helper in `openclaw-commune/src/outbound.ts` generates a stable UUID-v4 per logical send; any future retry logic added to `runtime.http.fetch` or the send-queue MUST preserve that nonce across attempts, not generate a new one. If a new nonce is generated per attempt, the dedup is defeated and retries will double-post.
- **No operator action required** — the Commune gateway handles dedup server-side. The plugin already sends a nonce on every outbound (F061 Task 10), so the dedup kicks in automatically without any config change.
- **Content-mismatch detection**: if the plugin ever sends the same nonce with different content (client bug), the Commune gateway returns the **stored** row and logs a structured warn with SHA-256 hashes of both payloads. Raw content is never logged. Watch for `nonce content mismatch on retry` in gateway logs as a signal of a plugin-side bug.
- **Cleanup**: the Commune gateway sweeps old nonce rows daily with a 7-day retention window. Realistic retry windows are minutes, so this is generous. If an operator needs a longer window, it's configurable via the `DEFAULT_NONCE_RETENTION_DAYS` constant in `apps/gateway/src/jobs/cleanup-old-message-nonces.ts` (requires a gateway rebuild).

## Related documentation

- [configuration.md § Outbound Rate Limit](./configuration.md#outbound-rate-limit-f061) — config reference for `rateLimit.outbound`
- [architecture.md § Reconnect Backfill](./architecture.md#reconnect-backfill-f061) — internals of `performReconnectBackfill`
- [architecture.md § Redirect-safe outbound fetching](./architecture.md#redirect-safe-outbound-fetching-f061) — internals of `safeFetch`
- [security.md § Redirect-safe fetching](./security.md#redirect-safe-fetching-f061) — threat model
- [security.md § Outbound Rate Limiting](./security.md#outbound-rate-limiting-f061) — defense-in-depth model
- Repo-root `docs/features/f061-pre-launch-hardening.md` — feature spec
- Repo-root `docs/plans/F061-pre-launch-hardening.md` — implementation plan + execution log + L033 finding
- Repo-root `LEARNINGS.md` L033 — cursor anchor edge case (informational)
