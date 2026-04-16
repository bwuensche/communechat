# Project Learnings

Solutions to problems encountered during development. **Read this before debugging.**

## How to Use This File

1. **Before debugging**: Search this file for related keywords
2. **After solving a tricky bug**: Add an entry (keep it brief)
3. **Regular maintenance**: Archive entries older than 3 months to `docs/archive/learnings/`

## Quick Reference (Most Common)

| Symptom                                                    | Solution                                                                       | See  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ | ---- |
| `db.execute()` result undefined on `.rows`                 | Drizzle returns array directly, not `{ rows: [] }`                             | L007 |
| Multiple queries per user in list                          | Use batch queries with `inArray()` + `groupBy()`                               | L006 |
| Browser prompts not accessible                             | Build modal with `role="dialog"` and ARIA                                      | L006 |
| Hardcoded colors in CSS                                    | Use design system variables `var(--color-*)`                                   | L006 |
| JSON.stringify cannot serialize BigInt                     | Use `serializeRole()` from `lib/serializers.ts`                                | L001 |
| File upload fails with 500 error                           | Run `bash tools/scripts/setup-minio.sh` to create S3 buckets                   | L002 |
| Password auth fails after secret rotation                  | PostgreSQL/MinIO store credentials in volumes, not env vars                    | L013 |
| Internal endpoints return 401                              | Use separate router for internal routes (no auth)                              | L003 |
| Ghost users stuck in voice rooms                           | Stale Redis data without TTL - now fixed with auto-expiration                  | L004 |
| Component import fails at runtime                          | Missing index.ts export file                                                   | L005 |
| Feature ID conflict/duplicate                              | Check "Next Available Feature ID" in BACKLOG.md                                | L008 |
| Constants undefined at runtime                             | Used `import type` for runtime values - use regular import                     | L009 |
| "Maximum update depth exceeded" with useKeyboardShortcuts  | Wrap shortcuts array in `useMemo()`                                            | L010 |
| API returns flat structure, frontend expects nested        | Backend response must match TypeScript interface exactly                       | L011 |
| `?after=<messageId>` returns the anchor row                | Reconnect-backfill must de-dup by ID; see L033 for the L025-family root cause  | L033 |
| Phantom pub/sub events on transaction rollback             | Move broadcast/audit/counter emission AFTER `db.transaction()` commit          | L034 |
| Sequential saves with `baseVersion` fail VERSION_CONFLICT  | `set_updated_at()` trigger stored µs, but JS/ISO round-trip is ms; truncate    | L035 |
| CSRF validation fails after session restore                | `/users/@me` must issue fresh CSRF token if cookie missing                     | L014 |
| LiveKit "invalid API key" 401 errors                       | Use `LIVEKIT_KEYS="key: secret"` (space after colon)                           | L015 |
| Docker build fails with "path not found"                   | Check .dockerignore isn't excluding source directories                         | L016 |
| Cargo fails with "lock file version not understood"        | Update Rust version (v4 requires 1.77+)                                        | L017 |
| POST request returns 403 `CSRF_HEADER_MISSING`             | Add CSRF token to fetch headers (see L018)                                     | L018 |
| API fails with nonce ID (e.g., `1768854-abc123`)           | Filter out `pending` messages before using IDs in API calls                    | L019 |
| Voice chat users can't hear each other                     | Use `pauseUpstream()`/`resumeUpstream()` not `mute()`                          | L020 |
| SVG icons render at 0px or collapse in buttons             | Add `padding: 0` to button + `.btn svg { width; height }` in CSS module        | L021 |
| Teal hover background with gray text (poor contrast)       | Use `--color-bg-subtle` for hover backgrounds, not `--color-interactive-hover` | L022 |
| Feature has backend but no UI to trigger it                | Always implement complete user flow, not just backend logic                    | L023 |
| WebSocket messages appear N times (N = connected users)    | Use ONE Redis subscription per server, not per user                            | L024 |
| React 19 TS errors: `JSX.Element`, `useRef()`, `RefObject` | Use `React.JSX.Element`, add initial arg, use `T \| null`                      | L034 |
| Unread indicators reappear after server switch             | Timestamp round-trip through JS Date loses microseconds — use INSERT...SELECT  | L025 |
| Renaming a table with many FK references                   | `ALTER TABLE RENAME` preserves all FKs — no need to retarget                   | L033 |
| Redis hgetall+hset loses data under concurrent writes      | Use Lua script for atomic read-modify-write on Redis hashes                    | L026 |
| Thread summaries fail with >100 messages loaded            | Deduplicate + chunk arrays to stay within gateway validation limits            | L027 |
| Permission denied after role update (stale projection)     | Wrap projection recompute DELETE+INSERT in a transaction                       | L028 |
| BigInt("-1") sets all permission bits including ADMIN      | Validate bitmaps as non-negative and within 64-bit range                       | L029 |
| Stale over-permissive bitmaps after mutation error         | Propagate projection recompute errors, don't swallow them                      | L030 |
| Voice channels disappear on reload/server switch           | `getViewableChannelIds` was text-only; add channelType param                   | L031 |
| `apiCall` throws on void-response endpoints (DELETE, etc)  | Use manual `response.ok` check for endpoints that return no JSON body          | L032 |
| DM list/lookup slow with many conversations                | Replace N+1 loop with SQL join; batch participant + unread queries             | L035 |
| Background task errors silently swallowed                  | Use `logBackgroundError(task)` instead of `.catch(() => {})`                   | L036 |
| CSS sanitizer regex bypassed with escape sequences         | Normalize CSS escape sequences before regex validation                         | L038 |
| INCR+EXPIRE race causes permanent rate-limit lockout       | Use atomic Lua script for Redis counters                                       | L039 |

---

## Active Learnings

### L039: Redis INCR + separate EXPIRE race condition causes permanent lockout

**Date**: 2026-04-16
**Category**: Redis / Rate Limiting / Atomicity
**Severity**: Medium — only triggers on process crash between the two commands, but causes permanent lockout when it does.

**Problem**: The original rate limiter ran `INCR key` then `EXPIRE key ttl` as two separate Redis commands. If the process crashed (or Redis connection dropped) after INCR but before EXPIRE, the counter existed without a TTL. Subsequent requests incremented it forever, permanently blocking that IP/user for that action.

**Fix**: Replace with an atomic Lua script that performs INCR + conditional EXPIRE + TTL read in a single `EVAL`. Redis executes Lua atomically — no partial state possible.

**Prevention**: Any Redis pattern where two commands must both succeed should use a Lua script or pipeline. Watch for INCR+EXPIRE, HSET+EXPIRE, and SET+EXPIRE patterns.

**See**: `packages/gateway-shared/src/redis.ts` (`checkRateLimitGeneric`)

### L035: `set_updated_at()` trigger + JS Date precision mismatch breaks optimistic concurrency

**Date**: 2026-04-15
**Category**: Database / Timestamp precision / Optimistic concurrency
**Severity**: High — silently bricks client-side retry loops that key off `updated_at`; caught late via Chrome-level verification, NOT unit or integration tests that accidentally dodge the round-trip.

**Symptoms**: A client saves an artifact, captures the returned `updatedAt` ISO string, then saves again using that value as `baseVersion`. Second save rejects with `409 VERSION_CONFLICT` even though the client's view is the freshest one that exists — the editor becomes unable to do two sequential saves and the user is prompted to reload in a loop.

**Root cause**: `packages/db/migrations/0029_fix_agent_user_type_sync.sql` defines a BEFORE UPDATE trigger `trg_artifacts_updated_at` that runs `set_updated_at()`:

```sql
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
```

Postgres's `NOW()` returns microsecond precision (`.735214`). The trigger overwrites any JS-Date value the service layer passed in, so storage always has µs precision. But JS `Date` and `.toISOString()` only carry milliseconds (`.735`). Sending the ms value back as `baseVersion` then parsing it via `new Date(baseVersion)` reconstructs `.735000` — not `.735214` — so the optimistic-concurrency WHERE clause `updated_at = baseVersion` never matches.

Related to L025 (JS Date loses µs on round-trip) and L033 (cursor tiebreakers need immutable IDs). This time the same root cause manifests in a write path rather than a read cursor.

**Fix** (F063 hardening PR-1, 2026-04-15): truncate the trigger's `NOW()` to ms.

```sql
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := date_trunc('milliseconds', NOW());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
```

Everything above (Drizzle JS Date, response JSON, client cache) is already ms-precision; truncating the source to match makes the round-trip lossless. No user-visible timestamp loses meaningful information because displays round to seconds anyway. The trigger stays in place as a fallback for direct SQL updates that forget to set `updated_at`.

**Test guard**: `apps/gateway/src/__integration__/f063-save-transaction.test.ts` has a `"accepts sequential saves using the previous response's updatedAt as baseVersion (L035)"` case that exercises exactly this round-trip. Without the fix the test fails on save two.

**Prevention** (important): when adding optimistic-concurrency checks against a timestamp column:

1. Confirm the server-stored precision matches the client's serialization precision. JS = 3, Postgres = 6 by default — they will NOT match without truncation.
2. Avoid BEFORE UPDATE triggers that use raw `NOW()`; use `date_trunc('milliseconds', NOW())` or an explicit monotonic revision counter column.
3. Integration tests that feed the CREATE response's `updatedAt` into a save will pass even when broken, because CREATE doesn't fire the BEFORE UPDATE trigger. To catch the bug, the test MUST use a save-response's `updatedAt` as the next save's `baseVersion` (round-trip once through the trigger before the check).

**Alternative considered and rejected**: switch to a monotonic `revision INTEGER` column. Cleaner semantics (no timestamps involved) but adds a schema column, more invasive than truncating the trigger. Can be revisited in a future pass if precision issues bite again.

---

### L034: Transactional multi-table writes must broadcast AFTER commit

**Date**: 2026-04-15
**Category**: Gateway / Transactions / Real-time
**Severity**: Medium — phantom `artifact:updated` events on rollback are hard to debug because they only fire under rare failure paths (DB constraint violation, transient connection loss mid-save).

**Symptoms**: A service wraps a multi-table write in `db.transaction(async (tx) => ...)`, but also calls `broadcastToServer(...)`, `createAuditLog(...)`, or increments a Prometheus counter from inside the tx callback. On rollback, the pub/sub event has already been emitted — clients see an `artifact:updated` for state that was never actually persisted.

**Root cause**: `broadcastToServer` / `broadcastToChannel` publish synchronously to Redis pub/sub; audit log inserts run through a separate DB connection (`.catch(logBackgroundError(...))`); histogram observations hit in-process prom-client state. None of these participate in the transaction, so they fire regardless of whether the tx commits or aborts.

**Fix pattern (applied to F063 `saveArtifactWithVersion` and `createArtifact`)**: collect the values needed for side effects (the updated row, version number, editor identity) into local variables inside the tx callback, return them from the callback, and only invoke broadcast / audit / counter / histogram / background queues AFTER the `await db.transaction(...)` resolves. Any error (including `VERSION_CONFLICT` or nonce-race sentinels) exits before the side-effect block, so phantom events become impossible.

```typescript
// Anti-pattern:
await db.transaction(async (tx) => {
  await tx.update(artifacts).set(...).where(...);
  await tx.insert(artifactVersions).values(...);
  broadcastToChannel(channelId, { type: "artifact:updated", ... }); // ❌ fires on rollback
});

// Pattern:
const { updatedRow, versionNumber } = await db.transaction(async (tx) => {
  const [updated] = await tx.update(artifacts).set(...).where(...).returning();
  const [version] = await tx.insert(artifactVersions).values(...).returning();
  return { updatedRow: updated, versionNumber: version.versionNumber };
});
broadcastToChannel(channelId, { type: "artifact:updated", ... }); // ✅ only on commit
artifactSaveCounter?.inc({ type: "content" });
```

**Prevention**: when reviewing any `db.transaction(async (tx) => ...)` block, audit every call inside the callback. If it's not a `tx.*` query or an in-memory operation, it probably belongs outside.

---

### L033: `?after=<messageId>` cursor can include the anchor row (microsecond precision)

**Date**: 2026-04-13
**Category**: Backend / Pagination / Timestamp precision
**Severity**: Low — but silently emits duplicate events to reconnect-backfill callers

**Symptoms**: `GET /api/v1/channels/:id/messages?after=<anchorId>` returns the anchor message itself as the first element of the response, even though the intent is "newer than anchor". Discovered during F061 manual verification when the web client and OpenClaw plugin started using the cursor for reconnect backfill.

**Root cause**: At `apps/gateway/src/modules/messages/service.ts:484` the `after` filter is `gt(messages.createdAt, afterMessage.createdAt)`. Drizzle reads `afterMessage.createdAt` as a JS `Date` (millisecond precision) but Postgres stores the original timestamp at microsecond precision. Rows written with sub-millisecond digits (e.g. `...803456Z`) get truncated to `...803Z` on the read, and the comparison `stored_createdAt > truncated_value` is satisfied by the row itself. Same family of bugs as L025.

**Impact**: Reconnect-backfill clients receive one duplicate of the anchor per channel per reconnect unless they de-dup by ID.

**Fix applied (F061)**: Plugin-side de-dup at `openclaw-commune/src/gateway.ts` `backfillChannel` — a one-line filter (`if (m.id === lastSeenId) continue`) drops the anchor before it hits `normalizeWsEvent`/`onMessage`. The web client was already safe via existing de-dup in `apps/web/src/stores/messages.ts:621` (`channelMessages.some((m) => m.id === message.id)`).

**Long-term fix (deferred)**: tighten the cursor on the gateway side so the anchor is strictly excluded regardless of precision. Options: `or(gt(createdAt, afterCreatedAt), and(eq(createdAt, afterCreatedAt), ne(id, afterId)))`, or a simple `ne(messages.id, after)` tiebreaker. Deferred to avoid changing cursor semantics for other callers (e.g. `threads.test.ts`).

**Prevention**: When building a cursor-paginated endpoint, always add a tiebreaker by immutable ID — don't rely on timestamp uniqueness or precision round-tripping cleanly through any language's time types.

---

### L032: `apiCall` cannot be used for void-response endpoints

**Date**: 2026-03-12
**Category**: Frontend/API
**Severity**: Medium (tests fail, runtime error)
**Symptoms**: `TypeError: response.json is not a function` or empty body parse error when using `apiCall` with DELETE endpoints or toggle operations that return no JSON body.

**Root Cause**: `apiCall` always calls `response.json()` on success to extract typed data. Endpoints that return 200/204 with no body (e.g., `DELETE /sounds/:id`, `POST /sounds/:id/favorite`) have no JSON to parse.

**Fix**: For void-response endpoints, use manual `response.ok` checks:

```typescript
const response = await api.api.v1.sounds[":soundId"].$delete({
  param: { soundId },
});
if (!response.ok) {
  const error = await response.json();
  throw new Error(
    "message" in error ? String(error.message) : "Failed to delete",
  );
}
```

**Prevention**: Before using `apiCall`, check if the endpoint returns a JSON body. If it returns void/empty, use the manual pattern.

---

### L024: Per-user Redis subscriptions cause N² message broadcasts

**Date**: 2026-01-27
**Category**: WebSocket/Pub-Sub
**Severity**: Critical (feature appears broken - duplicate messages)
**Symptoms**: Stream chat messages (and other WebSocket events) appear N times where N is the number of users connected to the server. All viewers see duplicates. Affects F029 game events and potentially all channel messages.

**Root Cause**: The WebSocket connection manager was creating ONE Redis subscription handler PER USER for each server they joined. When a Redis message arrived, ALL handlers fired (N handlers), and each handler called `broadcastToServer()` which sent to ALL users (N users). Result: N² message deliveries instead of N.

**How it happens**:

1. User1 connects → creates handler1 for serverA (broadcasts to all users)
2. User2 connects → creates handler2 for serverA (broadcasts to all users)
3. User3 connects → creates handler3 for serverA (broadcasts to all users)
4. Redis publishes event →
   - handler1 fires → broadcasts to User1, User2, User3
   - handler2 fires → broadcasts to User1, User2, User3
   - handler3 fires → broadcasts to User1, User2, User3
5. Each user receives the message 3x (N² total sends)

**Code that caused it**:

```typescript
// WRONG - one subscription per user (in addConnection)
for (const serverId of serverIds) {
  const unsubscribe = await subscribeToServer(serverId, (event) => {
    handleRedisEvent(serverId, event); // Broadcasts to ALL users
  });
  conn.unsubscribes.set(serverId, unsubscribe); // Each user has their own
}
```

**Solution**: Manage ONE subscription per server, not per user:

```typescript
// Track server-level subscriptions (not per-user)
const serverSubscriptions = new Map<string, () => void>();

// In addConnection:
const isFirstUserInServer =
  !serverUsers.has(serverId) || serverUsers.get(serverId)!.size === 0;
if (isFirstUserInServer) {
  // Only create subscription for first user
  const unsubscribe = await subscribeToServer(serverId, (event) => {
    handleRedisEvent(serverId, event);
  });
  serverSubscriptions.set(serverId, unsubscribe);
}

// In removeConnection:
if (serverUsers.get(serverId)?.size === 0) {
  // Only unsubscribe when last user leaves
  serverSubscriptions.get(serverId)?.();
  serverSubscriptions.delete(serverId);
}
```

**Prevention**:

- When handling pub/sub subscriptions with broadcasts, verify subscription multiplicity
- One subscription per broadcast scope (channel/server), not per recipient
- Add tests verifying subscription count equals server count, not user count
- Watch for symptoms: identical messages appearing N times = likely N handlers firing

**Files**:

- `apps/gateway/src/ws/connection-manager.ts` - Fixed subscription model
- `apps/gateway/src/ws/connection-manager.test.ts` - Tests verifying correct behavior

---

### L025: JS Date loses microsecond precision on Postgres timestamp round-trip

**Date**: 2026-02-07
**Category**: Database/Timestamps
**Severity**: High (unread indicators permanently broken)
**Symptoms**: Channel unread indicators reappear after switching servers despite no new messages. The `/unread-counts` API returns `hasUnread: true` for channels the user already visited.

**Root Cause**: `markChannelAsRead` read a message's `created_at` from Postgres into a JS Date (millisecond precision), then wrote it back as `last_read_at`. Postgres `NOW()` generates microsecond-precision timestamps (e.g., `12:00:00.123456`), but JS Date truncates to milliseconds (`12:00:00.123000`). The comparison `created_at > last_read_at` then evaluates to `true` for the very message that was "marked as read."

**Solution**: Use `INSERT INTO ... SELECT ... FROM messages` to keep the timestamp entirely within Postgres, never passing through JS Date. This preserves full microsecond precision.

**Prevention**:

- Never read a Postgres timestamp into JS and write it back when precision matters for comparisons
- Use SQL subqueries (INSERT...SELECT) to copy timestamps between tables
- If round-tripping is unavoidable, use `timestamp(3)` for millisecond precision columns

**Files**:

- `services/chat/src/services/read-state-service.ts` - Fixed `markChannelAsRead`

---

### L021: SVG icons collapse to 2px when relying only on HTML attributes

**Date**: 2026-01-21
**Category**: CSS/Frontend
**Severity**: Medium (visual bug)
**Symptoms**: Icons in buttons render extremely small (2px) or collapse completely, despite having `width="20"` and `height="20"` attributes on the SVG elements.
**Root Cause**: CSS resets, browser defaults, or inheritance can override HTML attributes on SVG elements. Relying solely on inline HTML attributes (`width="20" height="20"`) is unreliable.

**How it happens**:

1. Design system reset (`packages/design-system/src/css/reset.css`) sets `svg { max-width: 100%; height: auto; }`
2. Browsers add default padding to `<button>` elements
3. Button padding shrinks content area, `max-width: 100%` resolves to 0, SVG collapses
4. Even inline `style={{ width: 20, height: 20 }}` can lose to the cascade in some cases
5. Result: icon renders at 0px width or disappears entirely

**Solution**: Two things are needed for icon-only buttons:

```css
/* 1. Reset button padding */
.iconButton {
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 2. Explicit CSS sizing on SVG (overrides the reset) */
.iconButton svg {
  width: 16px;
  height: 16px;
}
```

For inline-styled buttons (no CSS module), use `padding: 0` on the button AND `style={{ width: 16, height: 16 }}` on the SVG.

**Prevention**:

- ALWAYS add `padding: 0` to icon-only buttons
- ALWAYS add `.buttonClass svg { width: Xpx; height: Xpx; }` in CSS modules
- Don't use emoji/unicode characters as icon substitutes (they don't scale or theme correctly)
- Don't rely on HTML attributes alone - they can be overridden by CSS resets

**Files**: Multiple components affected — see `ChannelList`, `VoiceChannel`, `ArtifactViewer`, `ArtifactBrowser`, `EmojiPicker`, `FilterPanel`, `Settlers`

---

### L022: --color-interactive-hover is for text, not backgrounds with regular text

**Date**: 2026-01-22
**Category**: CSS/Design System
**Severity**: Medium (accessibility - WCAG AA failure)
**Symptoms**: Hover states show teal/cyan backgrounds with gray text, making text hard to read. Contrast ratio ~2.8:1 (WCAG AA requires 4.5:1).

**Root Cause**: `--color-interactive-hover` (#38c7cd - bright teal) was misused as a background color. This token is intended for:

- Text color changes on links/buttons (e.g., link text on hover)
- Backgrounds where text also changes to `--color-text-inverse`

It should NOT be used as a background for elements with regular text colors.

**Correct usage**:

```css
/* WRONG - teal background with gray text */
.item:hover {
  background: var(--color-interactive-hover);
  /* text remains --color-text-secondary (gray) = poor contrast */
}

/* CORRECT - subtle background maintains contrast */
.item:hover {
  background: var(--color-bg-subtle);
  /* text remains readable on dark gray background */
}

/* ALSO CORRECT - teal background with inverse text */
.button:hover {
  background: var(--color-interactive-hover);
  color: var(--color-text-inverse); /* white text on teal */
}
```

**Prevention**:

- Use `--color-bg-subtle` for hover backgrounds on list items, menus, etc.
- Only use `--color-interactive-hover` as background when text changes to `--color-text-inverse`
- Test hover states visually - gray text on teal is a red flag

**Files**: 21+ CSS module files across apps/web/src/components/

---

### L020: LiveKit track.mute() silences audio to ALL participants, not just locally

**Date**: 2026-01-21
**Category**: Voice/LiveKit
**Severity**: Critical (breaks voice chat)
**Symptoms**: Users in voice rooms cannot hear each other. Speaking indicators don't show when people talk. This started after implementing a "noise gate" feature.
**Root Cause**: The noise gate implementation used `micPublication.track.mute()` to silence the microphone when audio level was below threshold. This is the **wrong API** - `mute()` is designed for user-initiated muting and stops audio transmission to **all** participants.

**How it happens**:

1. Noise gate monitors local audio level every 50ms
2. When level drops below threshold, calls `track.mute()`
3. LiveKit stops sending audio packets to the room server
4. All other participants receive silence
5. When user starts speaking, audio is still muted for a brief period
6. Combined with speaking indicator also filtering by audio level, indicators don't show

**The APIs explained**:
| Method | Purpose | Effect |
|--------|---------|--------|
| `track.mute()` | User-initiated mute (e.g., mute button) | Stops transmission, shows muted state to others |
| `track.unmute()` | User-initiated unmute | Resumes transmission |
| `track.pauseUpstream()` | Temporary pause (e.g., noise gate) | Stops transmission, **no visible state change** |
| `track.resumeUpstream()` | Resume after pause | Resumes transmission |

**Solution**: Replace mute/unmute with pauseUpstream/resumeUpstream:

```typescript
// WRONG - silences audio to all participants
if (audioLevel < threshold) {
  micPublication.track.mute();
}

// CORRECT - pauses upstream without visible mute
if (audioLevel < threshold) {
  const audioTrack = micPublication.track as LocalAudioTrack;
  audioTrack.pauseUpstream();
}
```

**Prevention**:

- Use `mute()`/`unmute()` ONLY for user-initiated actions (mute button)
- Use `pauseUpstream()`/`resumeUpstream()` for programmatic audio control (noise gates, voice activity detection)
- Read LiveKit documentation on track control methods before implementing audio features

**Files**: [apps/web/src/services/livekit.ts](apps/web/src/services/livekit.ts)

---

### L014: CSRF validation fails after session restoration due to token lifetime mismatch

**Date**: 2026-01-18
**Category**: Security/Authentication
**Severity**: High (breaks core functionality)
**Symptoms**: Users get 403 "CSRF_VALIDATION_FAILED" errors when trying to create servers, channels, or perform any state-changing action (POST, PUT, PATCH, DELETE) after returning to the app. The `csrf_token` cookie exists in the browser, but the frontend's `getCsrfToken()` returns `null`.
**Root Cause**: Token lifetime mismatch during session restoration:

| Token         | Lifetime | Issued On                    |
| ------------- | -------- | ---------------------------- |
| Access Token  | 15 min   | login, verify-email, refresh |
| Refresh Token | 7 days   | login, verify-email, refresh |
| CSRF Token    | 24 hours | login, verify-email, refresh |

**How it happens**:

1. User logs in - all three tokens issued
2. User closes browser but cookies persist
3. User returns after 24+ hours (CSRF expired) but within 7 days (refresh valid)
4. Auth init calls `/users/@me` - session successfully restored
5. **Problem**: `/users/@me` does NOT issue a fresh CSRF token (unlike login/refresh)
6. CSRF cookie has expired, browser deleted it
7. All state-changing requests fail with `CSRF_VALIDATION_FAILED`

**Silent failure pattern**: All stores use `headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined`. When `csrfToken` is null, the header is silently omitted rather than throwing an error.

**Solution**:

```typescript
// Backend: Issue CSRF token on session validation
// apps/gateway/src/routes/user-routes.ts
const existingCsrf = getCookie(c, CSRF_TOKEN_COOKIE);
if (!existingCsrf) {
  const csrfToken = generateCsrfToken();
  setCsrfCookie(c, csrfToken);
}
```

**Additional improvements**:

1. CSRF middleware now returns specific error codes (`CSRF_COOKIE_MISSING`, `CSRF_HEADER_MISSING`, `CSRF_TOKEN_MISMATCH`)
2. Frontend logs warning when CSRF token unavailable
3. Added `refreshCsrfToken()` and `ensureCsrfToken()` utilities for recovery
4. Auth store verifies CSRF availability after session restore

**Prevention**: Any endpoint that validates sessions (not just login/refresh) should issue fresh CSRF tokens if missing. Cookie expiry should be aligned with session duration.

**Files**: `apps/gateway/src/modules/auth/` (user routes), `apps/gateway/src/platform/csrf.ts` (CSRF middleware), [apps/web/src/lib/api.ts](apps/web/src/lib/api.ts), [apps/web/src/stores/auth.ts](apps/web/src/stores/auth.ts)

---

### L015: LiveKit authentication fails with "invalid API key" despite correct credentials

**Date**: 2026-01-18
**Category**: Infrastructure/LiveKit
**Severity**: Critical (blocks voice chat)
**Symptoms**: Voice channels return 401 Unauthorized with error `invalid API key: 3ncUru4CZL4jisoh`. The JWT token is signed correctly, but LiveKit rejects it. Media service logs show correct API key being used.
**Root Cause**: LiveKit server does NOT support environment variable interpolation in its YAML configuration file. The `keys:` section with `${LIVEKIT_API_KEY}: ${LIVEKIT_API_SECRET}` syntax is treated as a literal string, not substituted with actual values.

**How it happens**:

1. `livekit.prod.yaml` contains `keys: { ${LIVEKIT_API_KEY}: ${LIVEKIT_API_SECRET} }`
2. LiveKit reads this as the literal key `${LIVEKIT_API_KEY}` (not the value)
3. Media service reads env vars correctly and signs tokens with real key `3ncUru4CZL4jisoh`
4. LiveKit expects literal `${LIVEKIT_API_KEY}` but receives token signed with `3ncUru4CZL4jisoh` → rejects

**Solution**: Use LiveKit's native `LIVEKIT_KEYS` environment variable instead of YAML config:

```yaml
# docker-compose.prod.yml
environment:
  # Format MUST have space after colon: "key: secret"
  - "LIVEKIT_KEYS=${LIVEKIT_API_KEY}: ${LIVEKIT_API_SECRET}"
```

Remove or comment out `keys:` section from `livekit.prod.yaml`.

**Critical Format Requirement**: LiveKit requires `"key: secret"` format with a space after the colon. Using `"key:secret"` (no space) will fail with error: `Could not parse keys, it needs to be exactly, "key: secret", including the space`

**Prevention**: Never use `${VAR}` syntax in LiveKit YAML configs. Use environment variables that LiveKit natively reads: `LIVEKIT_KEYS`, `LIVEKIT_URL`, etc.

**Files**: [infrastructure/docker/docker-compose.prod.yml](infrastructure/docker/docker-compose.prod.yml), [infrastructure/docker/livekit/livekit.prod.yaml](infrastructure/docker/livekit/livekit.prod.yaml)

---

### L016: Docker build fails with "path not found" despite files existing locally

**Date**: 2026-01-18
**Category**: Infrastructure/Docker
**Severity**: High (blocks deployment)
**Symptoms**: Docker build fails with error like `failed to compute cache key: "/services/media/src": not found`. Running `ls services/media/src` locally shows files exist. Other services build successfully.
**Root Cause**: The `.dockerignore` file at repository root excludes the directory from Docker's build context. Docker cannot see files that are excluded by `.dockerignore`, even though they exist on disk.

**How it happens**:

1. `.dockerignore` contains pattern matching the source directory (e.g., `services/media`)
2. `docker build` creates build context by copying files, excluding `.dockerignore` patterns
3. Dockerfile tries to `COPY services/media/src ./src` but these files aren't in context
4. Build fails with "path not found"

**Common patterns that cause this**:

- Overly broad exclusions: `services/*`, `**/src`
- Leftover exclusions from previous refactoring
- IDE auto-generated `.dockerignore` entries

**Solution**: Remove the exclusion from `.dockerignore`:

```diff
- services/media
```

**Verification**: After fixing, check build context includes expected files:

```bash
docker build --no-cache -t test . 2>&1 | grep "transferring context"
# Should show reasonable size (not 0 bytes)
```

**Prevention**:

- Be specific with `.dockerignore` patterns - avoid wildcards for source code
- Document why each exclusion exists
- Test builds after adding to `.dockerignore`

**Files**: [.dockerignore](.dockerignore), Dockerfiles in affected services

---

### L017: Cargo build fails with "lock file version not understood" error

**Date**: 2026-01-18
**Category**: Infrastructure/Rust
**Severity**: High (blocks Rust service builds)
**Symptoms**: Rust Docker builds fail with error: `error: failed to parse lock file at: /app/Cargo.lock... lock file version '4' was found, but this version of Cargo does not understand this lock file`
**Root Cause**: Cargo.lock v4 format was introduced in Rust 1.77. If the Dockerfile uses an older Rust version (e.g., `rust:1.75`), it cannot parse lock files created by newer local Rust installations.

**How it happens**:

1. Developer has Rust 1.77+ installed locally (supports Cargo.lock v4)
2. Running `cargo build` locally creates/updates `Cargo.lock` with version 4 format
3. Dockerfile uses `FROM rust:1.75-slim-bookworm` (Cargo 1.75 doesn't support v4)
4. Build fails when trying to parse the v4 lock file

**Version compatibility**:

- Cargo.lock v1: Rust 1.0+
- Cargo.lock v2: Rust 1.38+
- Cargo.lock v3: Rust 1.41+
- Cargo.lock v4: Rust 1.77+ (January 2024)

**Solution**: Update Rust version in Dockerfile:

```dockerfile
# Before
FROM rust:1.75-slim-bookworm

# After
FROM rust:1.83-slim-bookworm  # Or latest stable
```

**Verification**: Check lock file version:

```bash
head -3 Cargo.lock
# Should show: version = 4
```

**Prevention**:

- Keep Dockerfile Rust version in sync with local development version
- Use `rust:1-slim-bookworm` (tracks latest stable) for production if acceptable
- Pin specific versions for reproducible builds, but update regularly

**Alternative**: Downgrade lock file by using older Rust locally (not recommended - lose dependency resolution improvements).

**Files**: `services/media/Dockerfile`, `services/media/Cargo.lock` (service removed — now handled by gateway)

---

### L018: POST requests in frontend stores require CSRF token

**Date**: 2026-01-18
**Category**: Security/Frontend
**Severity**: Medium (feature broken but detectable)
**Symptoms**: POST requests return 403 Forbidden with error `CSRF_HEADER_MISSING`. The endpoint works in tests or tools like Postman but fails from the browser.
**Root Cause**: Frontend store uses raw `fetch()` for POST request without including CSRF token in headers. Most stores already import and use CSRF utilities, but new endpoints can miss this pattern.

**How it happens**:

1. Developer adds new POST endpoint to backend
2. Adds corresponding `fetch()` call in frontend store
3. Uses simple headers: `{ "Content-Type": "application/json" }`
4. Forgets to include `X-CSRF-Token` header
5. Request fails with 403 in production (CSRF middleware rejects it)

**Pattern that causes this**:

```typescript
// WRONG - missing CSRF token
const response = await fetch(`${API_BASE}/threads/summaries`, {
  method: "POST",
  headers: { "Content-Type": "application/json" }, // Missing CSRF!
  credentials: "include",
  body: JSON.stringify({ messageIds }),
});
```

**Solution**: Import and use CSRF utilities from `../lib/api`:

```typescript
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";

const csrfToken = getCsrfToken();
const response = await fetch(`${API_BASE}/threads/summaries`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
  },
  credentials: "include",
  body: JSON.stringify({ messageIds }),
});
```

**Alternative**: Use `apiPost()` from `../lib/api` which handles CSRF automatically:

```typescript
import { apiPost } from "../lib/api";

const response = await apiPost("/threads/summaries", { messageIds });
```

**Prevention**: Before adding any `fetch()` with method POST/PUT/PATCH/DELETE:

1. Check if the store imports `getCsrfToken` and `CSRF_HEADER_NAME`
2. If not, add the import
3. Follow the spread pattern: `...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {})`

**Files**: [apps/web/src/stores/threads.ts](apps/web/src/stores/threads.ts), [apps/web/src/lib/api.ts](apps/web/src/lib/api.ts)

---

### L019: API calls fail when message IDs include nonces instead of UUIDs

**Date**: 2026-01-19
**Category**: Frontend/API
**Severity**: Medium (causes 400 Bad Request errors)
**Symptoms**: API calls fail with UUID validation errors when message IDs include nonce values (e.g., `1768854007052-0bi6stl`). This affects:

- Pagination: `GET /messages?before=<nonce>` fails
- Thread summaries: `POST /threads/summaries` with `{ messageIds: [...nonces...] }` fails

**Root Cause**: When sending a message, an optimistic message is created with `id: nonce` (a timestamp-based string). If code extracts message IDs without filtering, these nonces get sent to APIs that expect UUIDs.

**How it happens**:

1. User sends a message → optimistic message created with `id: nonce`, `pending: true`
2. Code maps all messages to their IDs: `messages.map(m => m.id)`
3. API receives nonce IDs mixed with real UUIDs
4. Server validates IDs as UUIDs → 400 Bad Request

**Solution**: Always filter out pending messages before extracting IDs for API calls:

```typescript
// WRONG - includes optimistic messages with nonce IDs
const messageIds = messages.map((m) => m.id);

// CORRECT - filter pending messages first
const messageIds = messages.filter((m) => !m.pending).map((m) => m.id);

// Or use helper functions in MessageList.tsx:
getOldestServerMessage(messages); // For pagination cursors
getServerConfirmedMessageIds(messages); // For batch ID operations
```

**Prevention**: When implementing any feature that sends message IDs to an API, always filter out `pending` messages first.

**Files**: `apps/web/src/components/MessageList/MessageList.tsx`

---

### L013: PostgreSQL and MinIO password authentication fails after secrets regeneration

**Date**: 2026-01-18
**Category**: Infrastructure/Deployment
**Severity**: High (blocks deployments)
**Symptoms**: Database migrations fail with `password authentication failed for user "commune"` even though `.env.prod` has correct credentials. S3 uploads may fail with authentication errors after changing MinIO credentials.
**Root Cause**: Both PostgreSQL and MinIO only use their credential environment variables during **initial initialization**. Once initialized, credentials are stored in their respective data volumes (`postgres_data`, `minio_data`). Changing `POSTGRES_PASSWORD` or `S3_ACCESS_KEY`/`S3_SECRET_KEY` in `.env.prod` does not update the actual stored credentials.

**How it happens**:

1. Service initially deployed with password X (stored in volume)
2. Secrets regenerated in `.env.prod` with new password Y
3. Container keeps running with existing data volume (password still X)
4. Migration/upload attempts to connect with password Y → authentication failure

**Solutions** (choose based on data requirements):

**For PostgreSQL**:

- **Option A** (preserve data): Manually update password in database
  ```bash
  docker exec -it commune-postgres psql -U postgres -d commune \
    -c "ALTER USER commune WITH PASSWORD 'new_password_from_env';"
  ```
- **Option B** (no data needed): Remove volume and reinitialize
  ```bash
  docker compose down
  docker volume rm commune_postgres_data
  docker compose up -d postgres
  ./deploy.sh --migrate
  ```

**For MinIO**:

- **Option A** (preserve files): Update via MinIO console
  1. Log into https://minio.${DOMAIN}
  2. Navigate to Identity → Users
  3. Change root user password
  4. Update `.env.prod` to match
- **Option B** (no files needed): Remove volume
  ```bash
  docker compose down
  docker volume rm commune_minio_data
  docker compose up -d minio
  ```

**Services that CAN be changed safely** (just update `.env.prod` and restart):

- ✅ `REDIS_PASSWORD` - Read at startup via `--requirepass` flag
- ✅ `LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` - Read at startup
- ✅ `JWT_SECRET` - Read at startup (invalidates existing tokens, users re-login)
- ✅ `INTERNAL_API_KEY` - Read at startup

**Prevention**:

1. `.env.prod` template now includes warnings for PostgreSQL and MinIO credentials
2. Document this behavior in deployment guides
3. Consider adding `--reset-db-password` / `--reset-s3-password` flags to `deploy.sh`
4. When rotating secrets, check if the service stores credentials in volumes

**Files**: [infrastructure/scripts/deploy.sh](infrastructure/scripts/deploy.sh), [infrastructure/docker/docker-compose.prod.yml](infrastructure/docker/docker-compose.prod.yml), `infrastructure/docker/.env.prod`

### L011: API response structure must match TypeScript interface exactly

**Date**: 2026-01-17
**Symptoms**: `Cannot read properties of undefined (reading 'id')` at Users.tsx:455. Frontend code tries to access `userWithActivity.user.id` but `user` is undefined.
**Root Cause**: Backend API returned flat structure `{ id, email, username, ... }` but TypeScript interface `UserWithActivity` defined nested structure with `user` object. Frontend code relied on the interface, causing runtime errors when shape didn't match.
**Solution**: Update backend response to match the interface:

```typescript
// Wrong - flat structure (doesn't match UserWithActivity interface)
const usersWithStats = userList.map((u) => ({
  id: u.id,
  email: u.email,
  username: u.username,
  loginCount: loginCountMap.get(u.id) || 0,
  serverCount: serverCountMap.get(u.id) || 0,
}));

// Correct - nested structure matching UserWithActivity interface
const usersWithStats = userList.map((u) => ({
  user: {
    // Nested user object
    id: u.id,
    email: u.email,
    username: u.username,
    // ... all User interface fields
  },
  isGlobalAdmin: adminSet.has(u.id),
  loginCount: loginCountMap.get(u.id) || 0,
  serverCount: serverCountMap.get(u.id) || 0,
}));
```

**Prevention**:

- When creating API endpoints, import and use the corresponding TypeScript interface from `@commune/types`
- Test API responses with actual API calls (curl) and verify structure matches interface
- Use TypeScript's return type annotation on API handlers to catch shape mismatches at compile time
- When frontend expects nested data, check backend response structure before debugging frontend code
  **Files**: `apps/gateway/src/routes/admin-routes.ts`, `packages/types/src/admin/index.ts`

### L010: useKeyboardShortcuts requires memoized shortcuts array to prevent infinite loops

**Date**: 2026-01-17
**Symptoms**: `Maximum update depth exceeded. This can happen when a component repeatedly calls setState inside componentWillUpdate or componentDidUpdate.` Error occurs when navigating to pages using `useKeyboardShortcuts` hook.
**Root Cause**: The `useKeyboardShortcuts` hook has `shortcuts` in its dependency array. When the shortcuts array is defined inline (not memoized), every render creates a new array reference. The hook detects the "change", calls `unregisterShortcut`/`registerShortcut` on the Zustand store, which triggers a state update and re-render, creating an infinite loop.
**Solution**: Always wrap the shortcuts array in `useMemo()`:

```typescript
// Wrong - creates new array on every render → infinite loop
useKeyboardShortcuts({
  shortcuts: [
    { key: 'refresh', combo: 'r', handler: () => {...} },
  ],
});

// Correct - stable array reference
const keyboardShortcuts = useMemo(
  () => [
    { key: 'refresh', combo: 'r', handler: () => {...} },
  ],
  [/* dependencies used in handlers */]
);

useKeyboardShortcuts({
  shortcuts: keyboardShortcuts,
});
```

**Prevention**:

- When using `useKeyboardShortcuts`, always define shortcuts with `useMemo()`
- Include any state/props used in handlers as dependencies
- Look for this pattern when debugging "Maximum update depth exceeded" errors
  **Files**: `apps/web/src/pages/Admin/Activity.tsx`, `apps/web/src/pages/Admin/Users.tsx`, `apps/web/src/pages/Admin/Dashboard.tsx`

### L009: `import type` strips runtime constants, causing undefined at runtime

**Date**: 2026-01-17
**Symptoms**: Game service returns 400 error with "Map not found". Constants like `DEFAULT_GAME_SETTINGS`, `PLAYER_COLORS` are undefined at runtime despite being imported.
**Root Cause**: TypeScript's `import type` syntax is for type-only imports - it's completely erased during compilation. Using it for runtime constants makes them `undefined`.
**Solution**: Separate type imports from value imports:

```typescript
// Wrong - constants become undefined
import type {
  GameLobby,
  DEFAULT_GAME_SETTINGS, // ← This is a const, not a type!
  PLAYER_COLORS,
} from "@commune/types";

// Correct - separate imports
import type { GameLobby } from "@commune/types";
import { DEFAULT_GAME_SETTINGS, PLAYER_COLORS } from "@commune/types";
```

**Prevention**:

- Only use `import type` for actual types (interfaces, type aliases)
- Runtime constants, enums, and classes need regular imports
- If unsure, use regular import - TypeScript will tree-shake unused code
  **Files**: (originally in services/bomberman, now removed)

### L007: Drizzle db.execute() returns rows directly, not wrapped in { rows: [] }

**Date**: 2026-01-16
**Symptoms**: `TypeError: Cannot read properties of undefined (reading 'map')` when processing raw SQL query results from `db.execute()`. Catch block returns generic error hiding the real issue.
**Root Cause**: Code assumed `db.execute()` returns `{ rows: RawData[] }` (like some PostgreSQL clients), but Drizzle returns the rows directly as an array. Accessing `.rows` on an array returns `undefined`.
**Solution**: Access the result directly without `.rows`:

```typescript
// Wrong - assumes { rows: [] } wrapper
const result = ((queryResult as unknown as { rows: T[] }).rows).map(...)

// Correct - Drizzle returns array directly
const result = (queryResult as unknown as T[]).map(...)
```

**Prevention**:

- When using `db.execute()` for raw SQL, remember it returns rows directly
- Add type safety to raw SQL queries or use query builder where possible
- Test raw SQL queries with console.log to verify return structure
  **Files**: `services/chat/src/services/pin-service.ts`

### L008: Feature ID F020 was duplicated causing confusion

**Date**: 2026-01-16
**Symptoms**: F020a-F020g was assigned to Plugin System, then F020 was separately assigned to Global Admin System. Git history has conflicting references. Required renumbering Plugin System to F021a-F021g.
**Root Cause**: No explicit tracking of "next available feature number" in BACKLOG.md. When scanning a long file, easy to miss that F020 was already allocated to sub-features.
**Solution**:

1. Added "Next Available Feature ID: F027" tracker to top of BACKLOG.md
2. Added "Adding New Features" guidelines section with rules for sub-features
3. Updated CLAUDE.md workflow to include feature ID reservation step
   **Prevention**:

- Always check BACKLOG.md's "Next Available Feature ID" before creating new features
- Increment the counter immediately after reserving, even if just drafting
- Sub-features (Fxxxa, Fxxxb) consume their base number - don't reuse it for standalone features
  **Files**: `BACKLOG.md`, `CLAUDE.md`, `LEARNINGS.md`

### L006: Code quality anti-patterns discovered during F020 review

**Date**: 2026-01-16
**Symptoms**: Multiple quality issues found during post-implementation review of F020 Global Admin System: N+1 query problem, incorrect table references, browser prompts instead of modals, hardcoded colors, missing validation.
**Root Causes**:

1. **N+1 Query Problem**: Using individual queries in `Promise.all()` instead of batch queries
   - Example: Fetching 20 users, then 40 individual queries for login/server counts
   - Result: 41+ queries instead of 3
2. **Wrong Table Reference**: Querying `users` table instead of `userLoginHistory` for login counts
   - Returned user count (1) instead of actual login attempt count
3. **Accessibility Issues**: Using browser `prompt()` and `alert()` instead of proper UI
   - Not accessible to screen readers, cannot be styled, poor UX
4. **Design System Violations**: Hardcoded hex colors instead of CSS variables
   - Example: `#10b981` instead of `var(--color-success-500)`
5. **Missing Validation**: Endpoints accepting arbitrary body without Zod schema validation

**Solutions**:

- **For N+1 queries**: Use batch queries with `inArray()` + `groupBy()`

  ```typescript
  // Bad: 40+ queries
  await Promise.all(
    users.map((u) => db.select().from(table).where(eq(table.userId, u.id))),
  );

  // Good: 1 query
  await db
    .select()
    .from(table)
    .where(inArray(table.userId, userIds))
    .groupBy(table.userId);
  ```

- **For table references**: Double-check the table name matches your intent
  - When querying for "login count", you need `userLoginHistory` not `users`
- **For accessibility**: Build proper modal components with `role="dialog"`, ARIA attributes
  - Never use browser `prompt()`, `alert()`, or `confirm()` in production UI
- **For design system**: Always use CSS variables from design tokens
  - Search for `var(--color-` in design system docs to find the right variable
- **For validation**: Add Zod schema to all endpoints that accept request bodies

**Prevention Checklist**:

- [ ] Before writing queries, check if you're fetching data in a loop → use batch queries
- [ ] When referencing tables, verify the table name matches what you're trying to fetch
- [ ] For user interactions requiring input, build proper form modals with ARIA support
- [ ] When adding colors, check design system first (`packages/design-system/src/css/tokens.css`)
- [ ] All POST/PATCH/PUT endpoints must have Zod validation via `zValidator()`

**Files**: `admin-routes.ts`, `admin-service.ts`, `global-admin-middleware.ts`, `Users.tsx`, `Admin.css`

### L005: Component folders must include index.ts export file

**Date**: 2026-01-14
**Symptoms**: Vite dev server error: `Failed to resolve import "../ComponentName" from "path/to/file.tsx". Does the file exist?` Component folder exists with ComponentName.tsx file inside, but import fails.
**Root Cause**: Components in `apps/web/src/components/` follow a folder-per-component structure. Imports use `import { Component } from '../Component'` pattern, which requires an `index.ts` file to re-export the component. Without it, the bare folder import fails.
**Solution**: Create `index.ts` in the component folder with `export { ComponentName } from './ComponentName';`
**Prevention**:

- When creating new components, always create the folder structure: `ComponentName/ComponentName.tsx`, `ComponentName.module.css`, and `index.ts`
- Check existing components for the pattern (most have it)
- Run dev server after creating components to catch missing exports early
  **Files**: All components in `apps/web/src/components/**/index.ts`

### L004: Voice room participants persist in Redis without TTL (ghost users)

**Date**: 2026-01-13
**Symptoms**: "TestUser" or other test participants always appear in voice rooms. Ghost users from crashed sessions or server restarts remain in participant lists indefinitely.
**Root Cause**: Participant entries in Redis (`voice:{channelId}:participants`) had no TTL. When WebSocket disconnect handlers don't run (server restart, crash, abnormal disconnect), participants never get removed from Redis.
**Solution**: Added 60-minute TTL to participant Redis hashes. TTL refreshes on every write (join, leave, mute/deafen/speaking, screen share start/stop, stream start/end), so active participants stay, but stale ones expire automatically after 1 hour of inactivity. The TTL constant (`PARTICIPANT_HASH_TTL_SECONDS = 3600`) is defined in `apps/gateway/src/modules/voice/service.ts`.
**Prevention**:

- Always add TTL to presence/session data in Redis (typical: 5-60 minutes depending on use case)
- Presence systems should assume cleanup handlers may not run
- Every write to a TTL'd hash must also refresh the TTL — otherwise the hash silently expires while still active
- For immediate cleanup: `redis-cli hdel voice:{channelId}:participants {userId}`
  **Files**: `services/media/` (removed — see [apps/gateway/src/modules/voice/service.ts](apps/gateway/src/modules/voice/service.ts))

### L003: Internal service endpoints must use separate router to avoid auth middleware

**Date**: 2026-01-13
**Symptoms**: Service-to-service calls return 401 Unauthorized even though no auth should be required. Chat service logs show "File service returned 401" when trying to link files to messages.
**Root Cause**: In Hono, `.use()` middleware with a pattern applies to ALL routes matching that pattern, regardless of definition order. Pattern `/files/:fileId` matched `/files/internal/files/link`, causing auth middleware to protect internal endpoints.
**Solution**: Create a separate router for internal endpoints (no auth middleware) and mount it independently in the main app. Move internal endpoints to `/api/v1/internal/*` path.
**Prevention**:

- Always use separate routers for service-to-service endpoints
- Mount internal router before other routes in index.ts
- Use distinct path prefixes (`/internal/*`) that can't be matched by other patterns
- Test internal endpoints with direct HTTP calls (not just through services)
  **Files**: `apps/gateway/src/routes/internal-routes.ts`, `apps/gateway/src/index.ts`

### L001: BigInt fields cannot be JSON serialized

**Date**: 2026-01-12
**Symptoms**: `TypeError: JSON.stringify cannot serialize BigInt` when returning JSON response from API
**Root Cause**: Database fields with `bigint('field', { mode: 'bigint' })` return JavaScript BigInt, which JSON.stringify() cannot handle
**Solution**: Convert BigInt to string before JSON serialization using a helper like `serializeRole()` in `apps/gateway/src/lib/serializers.ts`
**Prevention**: Always serialize BigInt fields to strings in route handlers before calling `c.json()`. Use shared serializers from `lib/serializers.ts`
**Files**: `apps/gateway/src/lib/serializers.ts`, `packages/db/src/schema.ts` (roles.permissions, channelPermissionOverrides.allow/deny)

### L002: S3 buckets must be created before file uploads work

**Date**: 2026-01-12
**Symptoms**: File/image uploads fail with 500 error, server logs show `ConnectionRefused: Unable to connect` or `S3 upload error` when trying to upload
**Root Cause**: MinIO container starts empty - S3 buckets (`commune-files`, `commune-avatars`) must be manually created before first use. Code references these buckets but they don't exist by default.
**Solution**: Run `bash tools/scripts/setup-minio.sh` after starting docker-compose to create required buckets with proper permissions
**Prevention**: The setup script is now part of QUICKSTART.md. New developers should run it during initial setup. Script is idempotent (safe to run multiple times)
**Files**: `tools/scripts/setup-minio.sh`, `apps/gateway/src/lib/s3.ts`, `QUICKSTART.md`

### L026: Redis hgetall + hset is not atomic — concurrent writes lose data

**Date**: 2026-02-07
**Symptoms**: Under concurrent append requests to the same stream, one append's data could be lost because both read the same `accumulatedContent`, concatenate independently, and overwrite each other.
**Root Cause**: Redis hash operations (`hgetall` → modify in JS → `hset`) are not atomic. Two concurrent requests can read the same value, each append their chunk, and the second write overwrites the first.
**Solution**: Use a Redis Lua script (`redis.call('HGET', ...) .. chunk` → `redis.call('HSET', ...)`) to atomically read, concatenate, validate length, and write back in a single command. Lua scripts execute atomically in Redis.
**Prevention**: Any Redis read-modify-write pattern should use Lua scripts or Redis transactions. This applies to counters, accumulators, and any state that multiple clients modify concurrently.
**Files**: `services/chat/src/services/stream-service.ts`

### L027: Frontend must chunk and deduplicate arrays sent to batch endpoints

**Date**: 2026-02-14
**Category**: Frontend/API
**Severity**: Medium (feature breaks after scrolling or accumulating messages)
**Symptoms**: `POST /threads/summaries` returns 400 when a channel has >100 messages loaded. The gateway validates `messageIds` with `z.array(z.string().uuid()).max(100)`, but the frontend sends ALL loaded message IDs on every `messages.length` change.

**Root Cause**: Two compounding issues:

1. No chunking — unbounded array sent to an endpoint with a 100-item limit
2. No deduplication — every message count change re-requests summaries for ALL messages, not just new ones

**Solution**: Add `fetchedMessageIds: Set<string>` to the store, then in `fetchThreadSummaries`:

1. Filter out IDs already in `fetchedMessageIds` (deduplication)
2. Add unfetched IDs to the set immediately (prevent duplicate in-flight requests)
3. Chunk into batches of 100 (gateway limit)
4. Fire all batches in parallel with `Promise.all`
5. Merge results

**Prevention**:

- When sending arrays to batch endpoints, always check for server-side size limits
- Track which IDs have already been fetched to avoid redundant requests
- Chunk arrays to stay within validation limits rather than removing the limit

**Files**: `apps/web/src/stores/threads.ts`, `apps/web/src/stores/threads.test.ts`

---

### L028: Projection recompute DELETE+INSERT must be wrapped in a transaction

**Date**: 2026-02-18
**Category**: Database/Permissions
**Severity**: High (legitimate users denied access)
**Symptoms**: After a role update, some users are temporarily denied access to channels they should have permission for. The denial is transient — a retry moments later succeeds.
**Root Cause**: Channel projection recompute performs a DELETE (remove old projection row) followed by an INSERT (write new computed bitmap). Without a transaction, there is a window between the DELETE and INSERT where a concurrent permission check sees no projection row and triggers fail-closed denial.
**Solution**: Wrap the DELETE + INSERT in a database transaction so the operation is atomic:

```typescript
await db.transaction(async (tx) => {
  await tx.delete(channelMemberProjections).where(...);
  await tx.insert(channelMemberProjections).values(...);
});
```

**Prevention**: Any DELETE + INSERT pair that replaces a row used for authorization checks must be transactional. Fail-closed systems amplify the impact of missing rows.
**Files**: `apps/gateway/src/lib/permissions-projection.ts`

---

### L029: BigInt bitmap validation — reject negative values and values beyond 64-bit range

**Date**: 2026-02-18
**Category**: Security/Validation
**Severity**: Critical (privilege escalation)
**Symptoms**: A crafted permission bitmap value of `-1` grants all permissions including ADMINISTRATOR. `BigInt("-1")` in two's complement representation sets all 64 bits.
**Root Cause**: Permission bitmaps sent by clients were parsed with `BigInt(value)` without validating the range. Negative BigInt values and values exceeding 64 bits can set permission bits that the client should not be able to set, including ADMINISTRATOR.
**Solution**: Validate all incoming bitmap values:

```typescript
function validateBitmap(value: bigint): boolean {
  return value >= 0n && value < 1n << 64n;
}
```

**Prevention**: All permission bitmap inputs from clients must be validated as non-negative and within the 64-bit unsigned range before any processing. Never trust client-supplied bitmaps without bounds checking.
**Files**: `packages/utils/src/validation.ts`

---

### L030: Projection recompute errors must propagate, not be silently swallowed

**Date**: 2026-02-18
**Category**: Permissions/Error Handling
**Severity**: High (stale over-permissive bitmaps)
**Symptoms**: A user retains permissions from a role that was already removed. The role mutation API returned success, but the projection still contains the old (more permissive) bitmap.
**Root Cause**: The projection recompute triggered after a role/permission mutation was wrapped in a try/catch that logged the error but did not re-throw. The mutation endpoint returned 200 OK to the caller, but the projection was never updated. Subsequent permission checks read the stale, over-permissive projection.
**Solution**: Let projection recompute errors propagate to the caller. The mutation should fail (or at minimum return a warning) if the projection cannot be updated:

```typescript
// WRONG — silently swallows recompute failure
try {
  await recomputeProjection(serverId);
} catch (e) {
  log.error(e);
}

// CORRECT — propagate the error
await recomputeProjection(serverId); // throws on failure, rolls back mutation
```

**Prevention**: Never swallow errors in security-critical post-mutation hooks. If a projection recompute fails, the permission state is inconsistent — this must be surfaced, not hidden.
**Files**: `apps/gateway/src/lib/permissions-projection.ts`

---

### L031: getViewableChannelIds was text-only, hiding voice channels from API and WebSocket

**Date**: 2026-02-19
**Category**: Permissions/API
**Severity**: High (voice channels invisible to users)
**Symptoms**: Voice channels disappear from the sidebar on page reload or server switch. They still exist in the database (duplicate name check blocks re-creation) and users already in a voice call can still communicate, but no voice channels appear in the channel list.

**Root Cause**: `getViewableChannelIds()` in `permissions.ts` was hardcoded to filter `eq(channels.type, "text")`. This function was originally written for the search feature (F010) where only text channels are relevant (voice channels have no messages). However, it was later reused by:

1. `channel-service.ts:getServerChannels()` — the channel listing API, which filtered its results through `getViewableChannelIds` causing voice channels to be silently excluded
2. `connection-manager.ts` — WebSocket channel subscriptions, meaning real-time events for voice channels were also missed

**How it happens**:

1. `getServerChannels()` fetches ALL channels from the database (text + voice)
2. It then calls `getViewableChannelIds()` to get the user's viewable channel IDs
3. `getViewableChannelIds()` queries only `type = "text"` channels
4. The filter step removes all voice channels since they're not in the viewable set
5. API returns only text channels — voice channels silently dropped

**Solution**: Added an optional `channelType` parameter to `getViewableChannelIds()`:

```typescript
export async function getViewableChannelIds(
  userId: string,
  serverId: string,
  channelType?: "text" | "voice", // omit for all types
): Promise<PermissionResult<string[]>>;
```

Callers that need text-only (search, agent context) now pass `"text"` explicitly. Channel listing and WebSocket callers omit the parameter to get all types.

**Prevention**:

- When reusing a query helper in a new context, verify its filters match the new use case
- Functions with hardcoded type filters should accept the filter as a parameter
- If a function name suggests general behavior (e.g., "getViewable**Channel**Ids"), it should not silently exclude channel types

**Files**:

- `services/chat/src/lib/permissions.ts`
- `apps/gateway/src/lib/permissions.ts`
- `services/chat/src/services/search-service.ts`
- `apps/gateway/src/services/search-service.ts`
- `services/chat/src/services/agent-context-service.ts`

---

### L033: ALTER TABLE RENAME preserves FK references — use it for zero-migration table renames

**Date**: 2026-03-13
**Symptoms**: Need to rename `users` table to `actors` with 34 FK references across the schema
**Root Cause**: N/A (design decision, not a bug)
**Solution**: `ALTER TABLE users RENAME TO actors` preserves all FK references automatically — no need to drop and recreate constraints. Split credentials into `user_credentials` (humans) and metadata into `agents` (agents) to eliminate sentinel values. Use a phased approach: (1) additive tables + dual-write, (2) rename + drop columns, (3) drop backward-compat view.
**Prevention**: When designing multi-actor-type systems, separate identity from authentication from the start. Avoid sentinel values (fake emails, `AGENT_NO_LOGIN` passwords) — use separate detail tables per actor type instead.
**Files**: `packages/db/migrations/0034_*.sql`, `0035_*.sql`, `0036_*.sql`, `packages/db/src/schema.ts`

---

### L034: React 19 Type Changes — JSX.Element, useRef, RefObject

**Date**: 2026-03-15
**Category**: Frontend/TypeScript
**Symptoms**: TypeScript errors after upgrading to React 19: `Cannot find namespace 'JSX'`, `Expected 1 arguments, but got 0` on `useRef()`, `RefObject<T>` not assignable to `RefObject<T | null>`
**Root Cause**: React 19 types moved `JSX` namespace into `React.JSX`, `useRef<T>()` now requires an initial argument, and `RefObject` includes `null` in the type parameter.
**Solution**: Replace `JSX.Element` with `React.JSX.Element`, add `undefined` as initial arg to `useRef<T>(undefined)`, use `RefObject<T | null>` for ref props.
**Prevention**: Pin `babel-plugin-react-compiler` with exact version. When upgrading React major versions, search for `JSX.Element`, `useRef<.*>()` (no args), and `RefObject<` patterns.
**Files**: `apps/web/src/components/` (multiple files)

---

### L035: DM findOrCreateDM N+1 Query Loop

**Date**: 2026-03-16
**Category**: Backend/Performance
**Symptoms**: DM conversations page loads slowly for users with many DMs. DB query count scales linearly with conversation count (~2 queries per conversation).
**Root Cause**: `findOrCreateDM()` fetched all user's conversation IDs, then looped through each one with 2 queries (fetch conversation + check target participant). Similarly, `getUserConversations()` called `buildConversationPreview()` per conversation (2 queries each for participants + unread count).
**Solution**: Replace the loop in `findOrCreateDM` with a single SQL join (`dmParticipants → dmConversations → dp2`). Batch-load participants and unread counts in `getUserConversations` with 2 queries total. Reuse loaded data in `createConversation` preview.
**Prevention**: When building "find among user's items" patterns, always use a join instead of fetching IDs then looping. For list endpoints, batch-load related data with `inArray()`.
**Files**: `apps/gateway/src/modules/dms/service.ts`

---

### L036: Fire-and-Forget `.catch(() => {})` Hides Production Failures

**Date**: 2026-03-16
**Category**: Backend/Observability
**Symptoms**: Embedding queue failures, agent status clearing failures, and artifact embedding failures went unnoticed. System appeared healthy but features silently degraded.
**Root Cause**: 7 fire-and-forget operations used `.catch(() => {})`, swallowing all errors including network failures, permission issues, and service unavailability.
**Solution**: Created `logBackgroundError(taskName)` utility that returns a catch handler logging `[background] {task} failed:` with the error. Replaced all 7 sites.
**Prevention**: Never use `.catch(() => {})`. Always use `.catch(logBackgroundError("descriptive-task-name"))` from `platform/background-tasks.ts`.
**Files**: `apps/gateway/src/platform/background-tasks.ts`, `messages/service.ts`, `agents/artifact-service.ts`

---

### L037: Redis session key format must include userId for bulk invalidation

**Date**: 2026-04-11
**Category**: Backend/Security
**Symptoms**: Admin session revocation (suspension, force-reset) silently fails. Suspended users retain access for up to 7 days.
**Root Cause**: Sessions stored as `session:${refreshToken}` but `invalidateUserSessions` tried to SCAN `session:${userId}:*` — pattern never matched any keys. The mismatch meant zero sessions were actually deleted.
**Solution**: Added `user-sessions:${userId}` Redis SET that tracks active refresh tokens. `storeSession` adds to SET, `deleteSession` removes from SET, new `invalidateAllUserSessions` uses SMEMBERS to find all tokens and DEL them in bulk.
**Prevention**: When designing Redis key schemes for data that needs both individual access (by token) and bulk operations (by user), maintain an explicit index SET. Never rely on SCAN patterns matching implicit key structure.
**Files**: `packages/gateway-shared/src/redis.ts`, `apps/admin-gateway/src/modules/admin/service.ts`

### L038: CSS sanitizer regex can be bypassed with CSS escape sequences

**Date**: 2026-04-11
**Category**: Frontend/Security
**Symptoms**: XSS possible via CSS `style` attributes using encoded values like `j\61vascript:` which bypass regex-based pattern matching.
**Root Cause**: `sanitizeCSSValue` checked patterns against raw CSS text. CSS allows hex escapes (`\XX`), char escapes (`\c`), and comments (`/**/`) that alter the decoded meaning without matching literal regex patterns.
**Solution**: Added `normalizeCSSEscapes()` that strips comments, decodes hex/char escapes, and removes null bytes before running pattern checks. Returns original CSS on pass to preserve legitimate values.
**Prevention**: Never validate CSS/HTML with regex alone. Always normalize/decode the input to its canonical form before checking patterns.
**Files**: `apps/web/src/lib/sanitize.ts`

---

### Template for New Entries

```markdown
### L00X: [Brief Descriptive Title]

**Date**: YYYY-MM-DD
**Symptoms**: [What you observed - include error messages]
**Root Cause**: [Why this happened]
**Solution**: [How to fix it]
**Prevention**: [How to avoid it in future]
**Files**: `path/to/relevant/files`
```

---

## Patterns to Avoid

### DON'T: Store presence/session data in Redis without TTL

**Why**: Stale entries persist indefinitely when cleanup handlers fail (crashes, restarts)
**Instead**: Always set TTL (5-60 min depending on use case) on presence data, refresh on activity (see L004)

### DON'T: Store WebSocket connections in memory without cleanup

**Why**: Memory leaks under load, connections persist after disconnect
**Instead**: Use Redis for connection state, implement heartbeat/cleanup

### DON'T: Query database directly in route handlers

**Why**: Bypasses connection pooling, causes leaks under load
**Instead**: Use `packages/db/` functions which handle pooling

### DON'T: Broadcast to all connections without filtering

**Why**: Leaks data across servers/channels, security issue
**Instead**: Use Redis pub/sub with proper channel namespacing

---

## Environment-Specific Gotchas

### Local Development

- Docker must be running for database/Redis/MinIO/LiveKit
- Ports: 5433 (Postgres), 6379 (Redis), 7880 (LiveKit), 9000/9001 (MinIO)
- `.env.local` must exist even if empty
- Run `bash tools/scripts/setup-minio.sh` after first `docker-compose up` to create S3 buckets

### CI/CD

- _To be documented when CI is set up_

### Production

- _To be documented when deployment is set up_

---

## Archived Learnings

<details>
<summary>Older entries (click to expand)</summary>

_No archived entries yet._

</details>
