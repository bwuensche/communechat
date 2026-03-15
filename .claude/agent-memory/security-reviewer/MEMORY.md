# Security Reviewer Memory - Commune

## Key Patterns Confirmed

### Toast Rendering (XSS)

- `ToastItem.tsx` renders `toast.title` and `toast.message` as React JSX text nodes
  (`{toast.title}`, `{toast.message}`) — NO dangerouslySetInnerHTML. Safe by default.
- Server-supplied `body.message` strings passed into toasts are therefore XSS-safe
  as long as they stay in the JSX text path (confirmed Feb 2026).

### handleIfRateLimited Pattern (c75ba5a)

- Module-level `lastRateLimitToastAt` is a mutable singleton — NOT thread-safe across
  concurrent microtasks, but JS is single-threaded so TOCTOU risk is minimal (informational).
- `RateLimitError` sets `this.name = "RateLimitError"` but does NOT call
  `Object.setPrototypeOf(this, RateLimitError.prototype)` — prototype chain broken when
  compiled to ES5 targets. Safe in modern bundler targets (ES2017+), but worth noting.
- Body-consumed-twice risk: `apiFetch()` calls `handleIfRateLimited()` which calls
  `response.json()` on 429. Stores that then call `await handleIfRateLimited(response)`
  manually BEFORE `await response.json()` on a raw `fetch()` response are safe because
  `handleIfRateLimited` throws on 429, so the second `.json()` is never reached.
  BUT stores using raw `fetch()` (not `apiFetch`) that call `handleIfRateLimited` AND
  then `.json()` on success paths could double-consume on non-429 statuses if not careful.
- Double-intercept risk: `apiFetch` auto-intercepts 429. Any store that uses `apiFetch`
  (via `apiPost`/`apiGet`/etc.) AND also calls `handleIfRateLimited()` manually will
  never reach the manual call because `apiFetch` throws first. No duplicate toast shown.

### Store Migration Inconsistency (c75ba5a)

- 8 stores updated: auth, channels, messages, servers, feedback, search, stream, threads
- auth.ts `register()` uses raw `fetch()` + manual `handleIfRateLimited()` — correct.
- auth.ts `login()`, `changePassword()`, `updateProfile()`, `uploadAvatar()`,
  `removeAvatar()` still use raw `fetch()` with NO `handleIfRateLimited()` — missing coverage.
- servers.ts `deleteServer()`, `leaveServer()` — no `handleIfRateLimited()` despite
  being mutation endpoints that could be rate-limited.
- channels.ts `reorderChannels()` — no `handleIfRateLimited()`.
- feedback.ts `uploadAttachmentsToReport()` — no `handleIfRateLimited()`.
- search.ts `loadMore()` — no `handleIfRateLimited()`.

### OpenClaw Commune Plugin Security Patterns (Mar 2026)

Reviewed `openclaw-commune/src/` fully. Key issues and their status:

- **SSRF via baseUrl** — FIXED (Task #7): `validateUrl()` exported from `runtime.ts`, called in
  `buildUrl()` before every API call. Blocks RFC-1918, loopback, link-local, non-http/https schemes,
  IPv6 loopback ([::1]) and mapped ([::ffff:*]) addresses.
- **SSRF via audioUrl** — FIXED (Task #7): `commune-audio.ts` now calls `validateUrl()` from
  `runtime.ts` (replacing the prior local `validateAudioUrl` helper) before fetching audio.
- **Token leakage in errors** — FIXED (Task #7): `httpError(operation, status, body)` exported from
  `runtime.ts`. Strips `Bearer \S+` from body, truncates to 200 chars. Used at all 15 throw sites
  across `outbound.ts`, `actions.ts`, `artifacts.ts`, `threading.ts`, `directory.ts`.
- **No request timeouts** — FIXED (Task #7): `http.fetch` and `http.upload` in `runtime.ts` both
  use `AbortController` with 30s timeout (`FETCH_TIMEOUT_MS`).
- **audioUrl OOM** — FIXED (Task #7): `commune-audio.ts` checks Content-Length before buffering,
  then streams via `ReadableStream` reader with running byte counter, aborting at 25MB. Also
  validates Content-Type must be `audio/*`.
- **checkServerPolicy gap** — FIXED (Task #7): `config.ts checkServerPolicy()` now denies when
  channelId is absent but the server has channel-level rules configured. Also denies when channelId
  is present but has no explicit rule and the server has other channel rules (unknown channel in
  allowlist-style config = deny).
- **Singleton stale api**: `getCommuneRuntime(api)` ignores api on subsequent calls after
  singleton creation — token rotations don't take effect. Pattern: singletons that capture
  config/api references must refresh them on each access. NOT YET FIXED.
- **serverId-as-accountId**: `outbound.ts` uses `target.serverId` as `accountId` lookup key —
  conflates two different ID namespaces. Explicit accountId should flow from channel.ts. NOT YET FIXED.

#### Fixed helpers to remember

- `validateUrl(raw: string): void` — throws on unsafe URLs. In `runtime.ts`.
- `httpError(operation, status, body): Error` — safe error constructor. In `runtime.ts`.
- `FETCH_TIMEOUT_MS = 30_000` — timeout constant in `runtime.ts`.

## Architecture Notes Relevant to Security Reviews

- Frontend stores use raw `fetch()` for auth endpoints (cookies/CSRF handled manually)
  and mix of raw `fetch()` and `apiFetch` helpers for other endpoints.
- Toast messages come from server JSON `body.message` field — rendered as React text nodes.
- Rate limit toast deduplication: 3s cooldown via module-level timestamp.
- OpenClaw plugin uses module-level singletons (`reconnectStates`, runtime singleton) —
  these are NOT reset between test runs unless explicitly cleared. Tests need teardown.
