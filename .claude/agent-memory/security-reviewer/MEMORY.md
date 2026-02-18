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

## Architecture Notes Relevant to Security Reviews

- Frontend stores use raw `fetch()` for auth endpoints (cookies/CSRF handled manually)
  and mix of raw `fetch()` and `apiFetch` helpers for other endpoints.
- Toast messages come from server JSON `body.message` field — rendered as React text nodes.
- Rate limit toast deduplication: 3s cooldown via module-level timestamp.
