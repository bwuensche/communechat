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

### OpenClaw Forward-Auth Security Patterns (Apr 2026)

Reviewed `openclaw-commune/src/forward-auth/` fully.

- **SSRF via tokenUrl** — NOT FIXED: `fetchToken()` in `authentik.ts:44` calls `globalThis.fetch(config.tokenUrl)` without calling `validateUrl()`. The existing `validateUrl()` in `runtime.ts` is not imported. Operator can point `tokenUrl` at RFC-1918 / IMDS. Fix: call `validateUrl(config.tokenUrl)` at construction time in `createAuthentikProvider()`.
- **Token refresh thundering herd** — NOT FIXED: `getHeaders()` has no in-flight deduplication. 20 concurrent requests all see `isExpired()===true` and fire 20 parallel token endpoint calls. Fix: share a `refreshPromise: Promise<TokenState> | null` to coalesce concurrent refreshes.
- **client_secret in error logs** — MEDIUM: `fetchToken()` error path includes raw response body text. If IdP echoes request params in error response, `client_secret` could appear in logs. `httpError()` helper exists but is not used here. Fix: route through `httpError()` and extend it to redact `client_secret=...` patterns.
- **provider.name header injection** — MEDIUM: `forwardAuth.name` flows into HTTP header name `X-${name}-Authorization` with no validation. Currently hardcoded to `"authentik"` so safe today. Future providers could inject CRLF. Fix: validate against `/^[a-zA-Z][a-zA-Z0-9-]*$/` before use; extract shared `buildForwardAuthHeaderName()` utility (header construction is duplicated between runtime.ts:145 and gateway.ts:50-52).
- **Empty string fallback in resolveForwardAuthConfig** — LOW: missing tokenUrl/clientId/clientSecret fall back to `""` instead of throwing. Misconfiguration deferred to first token fetch. Fix: add explicit empty-string guards in `index.ts`.
- **WS reconnect headers** — Informational: reconnect path correctly calls `buildWsHeaders()` before each `connect()` when `runtime.forwardAuth` is set. No actual staleness bug, but the wsHeaders threading through the call chain is fragile.
- **`injectForwardAuthHeaders` efficiency** — OK: O(1) on hot path (cache hit), `Object.entries()` allocation is negligible.
- **`capitalize` duplication** — minor DRY: inlined in `gateway.ts:51-52`, defined as function in `runtime.ts`. Consolidating also fixes the header-injection risk.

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

### GenUI Component Security Patterns (Mar 2026 — F050/F052)

#### Gateway validation (component-validation.ts)

- `validateComponents()` runs on both `createMessage` and `updateMessage` in service.ts.
- `blockUpdates` path in `updateMessage`: no array length cap on the blockUpdates array
  itself (no `MAX_BLOCK_UPDATES` constant). An agent can send 10,000 update entries and
  cause O(N\*M) work (N updates × M blocks) — DoS risk (Medium).
- `applyBlockUpdates` does a shallow `{ ...blocks[idx], ...fields }` spread without
  re-validation until AFTER the loop. The per-block validation in `updateMessage`
  re-runs `validateBlock` on each merged block, so it is caught — but only for
  `blockUpdates` path. A `components` full-replace payload that passes `validateComponents`
  still goes into DB as-is; component validation only checks types/lengths, not semantic
  content (by design — this is acceptable).
- `media-gallery` block: `items` array has NO max length cap and NO URL validation.
  An agent can include 1000 items or `javascript:` URLs. Items render as `<img src=...>`
  in `MediaGallery.tsx` — not XSS (no innerHTML) but `javascript:` src is treated as
  navigation by some browsers. NOT YET FIXED.
- `section` block thumbnail / card thumbnail: URLs (accessory.url, thumbnail.url) are
  not validated against an allowlist or scheme check in component-validation.ts.
  `SectionBlock.tsx` and `CardBlock.tsx` render as `<img src=...>` directly. NOT YET FIXED.
- `SvgRecordingModal.tsx` line 40: `previewRef.current.innerHTML = sanitizeSVG(svgContent)` —
  FIXED (verified Apr 2026). The modal does call `sanitizeSVG()` before injecting. Prior memory
  entry was incorrect — this was already patched.
- `CodeBlock.tsx` uses `dangerouslySetInnerHTML` with output of `highlightCode()`.
  `highlightCode()` calls `hljs.highlight()` which HTML-encodes its output — safe.
  BUT if `language` is an unrecognised string, `hljs.highlight` throws and
  `highlightCode` returns `null`, falling through to the plain `{code}` path which
  is React text node (safe). Confirmed safe.
- `SvgBlock.tsx` correctly calls `sanitizeSVG()` before setting innerHTML.
- `sanitizeSVG` allows `<style>` tags (for CSS animations) but strips dangerous
  patterns via post-processing regex. Regex operates on the serialised string, not
  DOM — CSS comment tricks (`/**/`) could potentially bypass the pattern matching.
  Low/informational risk given DOMPurify is still the primary layer.

#### routes.ts double-json-parse pattern

POST `/channels/:channelId/messages` and PATCH `/messages/:messageId`:

- `zValidator("json", createMessageSchema)` runs first, parsing the body.
- Then `const body = await c.req.json()` is called again to extract `components` and
  `blockUpdates`. In Hono/Bun this re-reads a cached buffer — works correctly today.
- This is fragile: any middleware that consumes the body stream before the route handler
  would silently give `{}` for the second `.json()` call, dropping component data
  without error. Should use the validated body from `c.req.valid("json")` or extend the
  Zod schema. Medium priority hygiene issue.

### F053 Server & Platform Settings Security Patterns (Mar 2026)

Reviewed all F053 implementation files fully. Key findings:

#### Architecture

- `GET /api/v1/servers/:id/settings` — requires only `authMiddleware`, NOT server membership.
  Any authenticated user can read any server's settings. Intentional design (settings deemed
  non-sensitive). See routes.ts:300.
- `PATCH /api/v1/servers/:id/settings` — server ownership enforced in `settings-service.ts:61`
  via `server.ownerId !== userId`. Zod schema restricts enum values and number ranges.
- `PATCH /api/v1/admin/settings` — protected by `globalAdminMiddleware`. Admin middleware checks
  revocation list in Redis AND always verifies `isGlobalAdmin()` in DB (does NOT rely on JWT
  flag alone). Suspended admin accounts are NOT blocked here — suspension is login-time-only.
- `startScreenShare` in voice service (lines 501-558): fail-closed — if server settings can't
  be read, returns PERMISSION_DENIED (not allows). Correct.
- `uploadFileToChannel` in files service (lines 187-189): fail-OPEN on settings error — falls
  back to `DEFAULT_SERVER_SETTINGS` rather than denying. See files/service.ts:187-188.
- `updateServerSettings` DB update (settings-service.ts:68-71) uses only `eq(servers.id, serverId)`
  without `isNull(deletedAt)` guard — safe because the `findFirst` at line 52-54 already gates
  on `isNull(servers.deletedAt)` and returns NOT_FOUND before reaching the update.
- Redis cache for platform settings: 60-second TTL. After platform settings update, cache is
  invalidated (`redis.del`). If settings are tightened (e.g., disable uploads), uploads can
  proceed for up to 60s due to stale cache in concurrent requests hitting the old cached value.
  This window is small but real.
- No suspension check in `globalAdminMiddleware` — a suspended admin can still access the admin
  panel. Suspension only blocks `login()` in auth/service.ts. NOT YET FIXED.
- `logActivity` in admin/settings-service.ts (line 96) logs `{ previous: current, updated }` —
  the full settings objects. These are non-sensitive (no secrets), so this is acceptable.

#### Input validation

- Server settings Zod schema: `fileUploadMaxSizeMb: z.number().int().min(1).max(100)` — correctly
  rejects 0, negative, or non-integer values. `z.number().int()` rejects floats like 0.5.
- Platform settings Zod schema: same constraints.
- `maxScreenShareQuality`: enum-restricted at both server and platform level — no arbitrary string.
- `VoiceControls.tsx` fetches server settings on screen-share button click with NO auth headers
  (just `credentials: "include"`). No CSRF token needed because it is a GET request. Safe.
- `ScreenShareModal.tsx`: quality cap enforced client-side by filtering options. Server also
  enforces via `capScreenShareQuality` on the start-screen-share route. Defense in depth is correct.

#### Frontend security

- `LimitsTab.tsx` `handleSave` (line 104): correctly calls `getCsrfToken()` and includes
  `[CSRF_HEADER_NAME]: csrfToken` on the PATCH request. CSRF-safe.
- `PlatformSettingsPage.tsx` `handleSave` (line 86): same CSRF pattern — correct.
- Both pages render error/success messages as JSX text nodes — no XSS risk.
- `LimitsTab.tsx` fetches `GET /api/v1/servers/:id/settings` without CSRF (correct, GET).
- No frontend validation of API response structure — a crafted server response with unexpected
  field types would be cast blindly via `as ServerSettings`. Low risk (server controls response).

#### admin/routes.ts search pattern

- `query.search` in GET /admin/users and GET /admin/servers: `userListSchema` has
  `search: z.string().max(200).optional()` and `serverListSchema` has `search: z.string().max(200).optional()`.
  FIXED (verified Apr 2026) — max-length caps are in place. Prior memory entries were stale.

### commune-cli Security Patterns (Apr 2026)

- [commune-cli security review](project_commune_cli_security_apr2026.md) — Phase 2 findings all closed; new: --trace body redaction gap (M), dev-secret chmod gap (L), --password ps-aux warning missing (L). Core architecture (profile perms, CSRF, route-hash handshake, bootstrap privilege, install.sh SHA-256) all confirmed clean.

### Gateway API Security Audit (Apr 2026)

- [Gateway API audit](project_gateway_api_audit_apr2026.md) — CORS/CSRF/rate-limit/permission scan of both gateways; key finding: file upload rate limit defined but not called; PATCH agent settings missing requireScope; tokens leaked in login response bodies (TODO migration).

### F063 Artifact Editor Security Review (Apr 2026)

- [F063 security review](project_f063_security_review_apr2026.md) — design-phase review; 4 High findings: channelId scope gap on PUT broadening, version content disclosure after permission removal, 409 lock-holder identity leak, agent implicit edit upgrade via migration. Key spec amendments: mandate atomic Lua lock check, add rate limits to AC, add server-side type block for html/image, collaborationMode column in 0047.

### MapBlock Security Patterns (Mar 2026 — F053)

Reviewed `packages/types/src/components/index.ts`, `apps/gateway/src/modules/messages/component-validation.ts` (validateMapBlock), `apps/web/src/components/ai/ComponentBlocks/MapBlock.tsx`, and related CSS.

#### Confirmed safe

- `isValidLatLng()`: rejects NaN (NaN >= -90 is false), Infinity (explicit isFinite checks), and out-of-range values.
- `marker.color` and `route.color`: validated with `HEX_COLOR_REGEX` (`/^#[0-9a-fA-F]{6}$/`) at the gateway before SVG interpolation in `createColoredIcon()`. CSS injection to Leaflet `pathOptions.color` also mitigated.
- `marker.label`, `marker.description`: length-capped, rendered as JSX text nodes `{marker.label}` / `{marker.description}` — no innerHTML.
- `marker.clickAction` and route `id`: validated through `validateActionId()` (alphanumeric + `-_`, max 100 chars).
- `maxHeight`: validated via `CSS_DIMENSION_REGEX` at gateway AND `safeDimension()` regex on the frontend (defense in depth).
- `tileLayer`: enum-restricted to `"osm" | "satellite"` — no URL injection.
- OSM TileLayer uses a hardcoded URL constant (`OSM_TILE_URL`) — agent cannot influence tile URL.
- Popup rendered via React-Leaflet `<Popup>` component with React children — no innerHTML.
- Lazy loading of MapBlock (Leaflet) via `React.lazy()` — correct, Leaflet not loaded for non-map messages.

#### Issues found

- **marker.icon field not validated** (Medium): `MapMarker.icon` (emoji/icon name) is not checked in `validateMapBlock()` — no type check, no length cap. Field is rendered as `{marker.icon}` (JSX text node, so XSS-safe), but a malicious agent can send a megabyte-length string. Add `MAX_MAP_MARKER_ICON_LENGTH` (e.g. 50 chars) and validate.
- **marker.id has no length cap** (Low): `marker.id` is validated as a non-empty string but has no upper bound. IDs are used as React `key` props and sent back as `values[0]` in `map-click` interactions. Add a cap (e.g. MAX_ACTION_ID_LENGTH = 100).
- **route.id has no length cap** (Low): Same issue — `route.id` is non-empty string but unbounded. Add same cap.
- **satellite tileLayer unimplemented** (Info): The `"satellite"` value passes gateway validation but the frontend ignores `block.tileLayer` entirely — always renders OSM. A `"satellite"` block silently degrades to OSM with no error. Not a security issue but a logic gap.
- **CSS_DIMENSION_REGEX / SAFE_CSS_DIMENSION lint suppression** (Info): Both files suppress `security/detect-unsafe-regex`. The regexes are anchored and not catastrophically backtracking — suppression is conservative. No actual ReDoS risk.

### Audit System Security Patterns (Apr 2026 — F017/F020/F055)

Reviewed all audit-related files fully: admin-gateway audit-routes.ts, admin-gateway audit-service.ts,
gateway audit-service.ts, gateway admin/routes.ts, DB schema/migration, connection-manager.ts.

#### Critical issues found

- **Schema integrity bug**: `audit_logs.actor_id` is `NOT NULL` in the SQL migration (line 8 of 0006)
  BUT the Drizzle schema declares `onDelete: "set null"` — this combination means deleting a user
  will violate the NOT NULL constraint and fail at the DB level. NOT YET FIXED.
- **`GET /api/v1/admin/audit/:id` no UUID validation**: `entryId` is taken directly from path param
  with no z.string().uuid() check. Non-UUID input goes directly to Drizzle eq() — safe from SQLi
  but returns a confusing error rather than 400. LOW severity but should validate.
- **`GET /api/v1/admin/audit/:id` returns entries from any server**: There is no
  serverId-scope check on the single-entry endpoint. A global admin can retrieve any audit entry
  from any server by ID. In the context of the admin gateway (VPN-only, global-admin-only), this
  is by design and acceptable. NOT a vulnerability.

#### Confirmed safe

- All audit read routes (both gateways) are behind `globalAdminMiddleware` or `VIEW_AUDIT_LOG` RBAC check.
- `globalAdminMiddleware` checks Redis revocation list AND DB on every request (no JWT flag trust).
- No sensitive data (passwords, hashes, tokens) is logged in audit metadata. `logActivity` for
  USER_CREATED logs `{ email, username, grantedAdmin }` — email is sensitive but acceptable for admin audit.
- Drizzle parameterized queries throughout — no SQL injection risk.
- `cleanupOldAuditLogs()` is exported and tested but NOT scheduled in index.ts — no automatic
  deletion of audit logs currently. Manual or external call required.
- Rate limiting: 60 req/min per userId on audit endpoints (admin-gateway). Server-scoped audit
  has 60 req/min per userId+serverId.
- CSRF: admin-gateway has csrfMiddleware applied globally; audit routes are state-changing-GET only
  so CSRF exempt for reads is correct.
- WebSocket audit broadcast: `broadcastToAuditLogViewers` correctly checks `VIEW_AUDIT_LOG` per
  user before sending real-time events.
- `actionType` and `targetType` filters use `z.string().optional()` (no enum restriction) at query
  layer but are passed to Drizzle `eq()` — parameterized, no injection. However, invalid values
  simply return empty results, which leaks nothing.

#### Medium issues found

- **`cleanupOldAuditLogs` unscheduled**: The function is exported and tested but never called by
  any scheduler in `apps/gateway/src/index.ts`. Audit logs grow unbounded. Should be added to
  the setInterval jobs alongside other cleanup jobs. NOT YET FIXED.
- **`retentionDays` parameter unvalidated**: `cleanupOldAuditLogs(retentionDays)` accepts any
  number including 0 or negative — would delete ALL logs if called incorrectly. No guard.

### F057 Inbound Webhooks Security Patterns (Apr 2026)

See [f057_inbound_webhooks_security.md](f057_inbound_webhooks_security.md) for full details.

- **Delivery log requestBody unbounded** — NOT FIXED: `logDelivery()` stores full rawBody (up to 1MB) in TEXT column. Truncate to 4096 chars before insert.
- **Webhook enumeration oracle** — NOT FIXED: ingest endpoint returns 404 for unknown webhookId vs 401 for bad token. Fix: always return 401 from ingest path regardless of existence.
- **Formatter array-length caps missing** — NOT FIXED: Alertmanager `alerts` array and Grafana `evalMatches` array have no upper bound. Add MAX_ALERTS=50, MAX_EVAL_MATCHES=100.
- **UPDATE WHERE clause missing serverId** — NOT FIXED: updateWebhook/deleteWebhook/regenerateToken final UPDATE uses only `eq(id)`, not `eq(id) AND eq(serverId)`. Pre-read validates, but defense-in-depth issue.
- CSRF exemption is correct: `/api/v1/webhooks` (ingest) is exempt; management routes at `/api/v1/servers/:serverId/webhooks` are NOT exempt (different prefix).
- Token generation, storage (SHA-256 + timingSafeEqual), and CRUD permission checks all confirmed safe.

### Admin-Gateway IaC Support Security Patterns (Apr 2026 — API Key Auth + Bootstrap)

Reviewed `api-key-middleware.ts`, `bootstrap.ts`, `csrf.ts`, `global-admin-middleware.ts`,
`admin/service.ts` (deleteUser/updateUser), `admin/routes.ts` (new endpoints), `index.ts`.

- **Timing oracle in length check** — NOT FIXED: `providedBuf.length === configuredKey.length`
  short-circuits before `timingSafeEqual`, leaking key length. Fix: hash both buffers to SHA-256
  (fixed 32 bytes) before calling `timingSafeEqual`. VULN-001.
- **Bootstrap race condition** — NOT FIXED: `ensureBootstrapAdmin()` does check-then-act
  (adminCount read, then INSERT) without a DB transaction/advisory lock. Two concurrent instances
  can both pass the count guard. Fix: `pg_advisory_lock` or atomic `INSERT ... WHERE NOT EXISTS`.
  VULN-002. Low practical risk due to Bun startup order, but correctness matters for rolling deploys.
- **Shared rate-limit bucket for all API-key callers** — NOT FIXED: `SYSTEM_IAC_USER_ID`
  (`00000000-0000-0000-0000-000000000000`) is used as `adminId` in all rate-limit keys, so all
  IaC callers share one bucket. Fix: key on IP or hash(apiKey) for `isApiKeyAuth` requests. VULN-003.
- **Bootstrap grants admin to pre-existing user without actorType/suspension check** — NOT FIXED:
  a dormant account with the bootstrap email pre-created before deploy gets admin. Add
  `actorType === 'human'` and suspension guard. VULN-004.
- **`updateUser` lacks self-modification guard** — NOT FIXED: deleteUser and suspendUser both
  check `adminId === targetUserId`; updateUser does not. Admin can change their own email/password
  via admin API with no current-password confirmation. VULN-005.
- **No UUID validation on PATCH/DELETE /users/:id path params** — NOT FIXED: non-UUID strings
  go to Drizzle/Postgres and return confusing 500 errors. Use `zValidator("param", ...)`. VULN-006.
- **CSRF bypass ordering is correct**: `apiKeyMiddleware` (sets `isApiKeyAuth`) registered before
  `csrfMiddleware` (reads `isApiKeyAuth`) in index.ts. `exemptApiTokens: false` is correctly set
  to disable the `cmc_` token exemption for the admin-gateway.
- **Double-hash consistency confirmed**: `updateUser` explicitly SHA-256s before calling
  `hashPassword` (Argon2id only). `bootstrap.ts hashPasswordForBootstrap` does both SHA-256 then
  Argon2id inline. Both match the login flow. Correct.
- **`deleteUser` does not publish WebSocket disconnect event**: sessions are invalidated but the
  main-gateway WS connection for the deleted user stays open until next JWT expiry (15 min). INFO-004.
- **Bootstrap self-grant audit**: `grantedBy = userId` (self-reference) rather than
  `SYSTEM_IAC_USER_ID`. Recommend using system sentinel for clarity. INFO-003.
- **Confirmed safe**: `globalAdminMiddleware` requires BOTH `isApiKeyAuth AND isGlobalAdmin` —
  neither flag alone bypasses. API key feature can be disabled by omitting `ADMIN_API_KEY` (noop
  passthrough). `adminkey_` prefix correctly prevents interference with JWT Bearer tokens.

### Auth & Secrets Audit (Apr 2026)

Full scan of both gateways + gateway-shared for auth/secrets security.

#### JWT / Token Configuration (packages/gateway-shared/src/jwt.ts)

- Algorithm: HS256 (HMAC-SHA256) — correct for symmetric auth, no RS256 upgrade planned.
- JWT_SECRET length warning only (< 32 chars); enforced fatal in production. Good.
- JWT_SECRET is module-level singleton (`getJwtSecret()` called at import) — no per-request refresh if env changes. Acceptable.
- Access token: 15 min. Refresh token: 7 days. Correct durations.
- `verifyToken()` wraps `jwtVerify()` from `jose` — always validates `exp`, `iat`, alg binding.
- `authMiddleware` (gateway) checks `type === "access"` — refresh tokens rejected correctly.
- Admin `authMiddleware` also checks `type === "access"` — correct.
- LIVEKIT_API_KEY has a `"commune-api"` default fallback without a production guard — LOW risk (key itself is not sensitive, only LIVEKIT_API_SECRET matters which throws if missing).

#### Cookie Security (packages/gateway-shared/src/cookies.ts)

- All auth cookies: `httpOnly: true`, `secure: isProduction`, `sameSite: strict (prod) / lax (dev)`.
- Refresh token path scoped to `/api/v1/auth` — correct.
- CSRF token: NOT httpOnly (required by design), non-secure in dev only.
- `serializeCookie()` is hand-rolled — not using Hono's `setCookie` helper. Functionally equivalent; low risk.
- `parseCookies()` decodes with `decodeURIComponent` — handles encoded values correctly.

#### CSRF Comparison Timing Oracle

- `csrf.ts:82` and `cookies.ts:209`: length check `cookieToken.length !== headerToken.length` short-circuits before XOR comparison. Since CSRF tokens are always 64 hex chars (fixed format), the oracle only leaks "was the header token 64 chars?" — not the token itself. LOW/Informational risk.
- The `timingSafeEqual` from Node crypto is not used here (custom XOR loop). The custom loop is functionally constant-time in JS for equal-length strings, but the length check is not.

#### Tokens in Response Body (HIGH — NOT FIXED)

- `apps/gateway/src/modules/auth/routes.ts:258-261`: login, `/refresh`, and `/verify-email` all return `tokens: { accessToken, refreshToken }` in JSON response body alongside httpOnly cookie.
- `apps/web/src/pages/VerifyEmailPage.tsx:40-41`: reads `data.tokens.accessToken/refreshToken` and stores both in `localStorage`.
- The auth store `auth.ts` correctly uses httpOnly cookies and does NOT read from localStorage — so the stored tokens in localStorage are orphaned (unused by main auth flow).
- BUT the refresh token in localStorage is a valid long-lived (7d) credential exposed to XSS. Any XSS can exfiltrate it.
- Fix: Remove `tokens` from all three response bodies (login, refresh, verify-email). Remove `localStorage.setItem` from `VerifyEmailPage.tsx`.

#### S3 Secrets

- `apps/gateway/src/platform/s3.ts`: `getS3Credentials()` throws in production if S3_ACCESS_KEY/S3_SECRET_KEY absent. Good.
- `apps/gateway/src/platform/health.ts:87-88`: Duplicate S3 client construction with `|| "commune"` / `|| "commune123"` fallbacks — NOT guarded by `getS3Credentials()`. Health check can proceed with default creds in production. LOW risk (health check only, no data access); but inconsistency means no startup failure warning for unconfigured S3 in health path.

#### Production Email Not Implemented

- `apps/gateway/src/platform/email.ts:31`: throws `"Production email sending not configured"` in production. Registration flow is broken at email verification step in production unless extended. MEDIUM — operational, not a security vulnerability per se, but blocks registration entirely.

#### gitignore Status

- `.env` is in `.gitignore` (confirmed) and is NOT tracked by git. Correct.
- `.env.example` is tracked (appropriate — it contains only dev defaults, no real secrets).

#### Confirmed Safe Items (Apr 2026)

- VULN-001 (API key timing oracle) — FIXED: `api-key-middleware.ts` now hashes both sides with SHA-256 before `timingSafeEqual`. No length leak.
- VULN-002 (Bootstrap race) — FIXED: `bootstrap.ts` uses `pg_advisory_lock(8675309)`.
- Token revocation: `redis.get("revoked:{userId}")` checked in both admin `globalAdminMiddleware` (admin-gateway) and main `globalAdminMiddleware` (gateway).
- `requireScope()`: JWT users (null scopes) bypass scope checks by design — documented in middleware comment.
- WebSocket auth: cookies-only path for browser clients (no URL params), API tokens via Bearer header. Token type checked. ws:connect scope enforced for API tokens.
- No hardcoded production secrets found in source code.
- Admin login: rate-limited (5 attempts per 15 min per IP), suspension check, admin-only gate, login history recorded.
- Admin token refresh: re-checks `isGlobalAdmin()` against DB on every refresh.

#### Outstanding (NOT FIXED, from prior audits)

- VULN-003: Shared rate-limit bucket for all IaC API-key callers via SYSTEM_IAC_USER_ID.
- VULN-004: Bootstrap grants admin to pre-existing user without actorType/suspension check.
- VULN-005: `updateUser` lacks self-modification guard (unlike deleteUser/suspendUser).
- VULN-006: No UUID validation on PATCH/DELETE /users/:id path params in admin routes.

### Full Codebase Security Scan (Apr 2026 — UPDATED)

Comprehensive scan of apps/ and packages/ for code injection, XSS, SQLi, ReDoS, prototype pollution, command injection.

- **`SearchResultItem.tsx` XSS (HIGH, FIXED Apr 2026)**: Now calls `sanitizeHighlight()` (DOMPurify with ALLOWED_TAGS: ["mark"]) before `dangerouslySetInnerHTML`. Confirmed fixed — line 44 calls `sanitizeHighlight(rawHighlight)` and line 89 renders the sanitized result.
- **`NavigatorResultItem.tsx` XSS path** — FIXED: calls `sanitizeHighlight(displayContent)` on the highlight path (line 89). Safe path uses JSX text node.
- **`ChatMarkdown.tsx:128`**: `dangerouslySetInnerHTML={{ __html: highlighted }}` — highlighted comes from `hljs.highlight()` which HTML-encodes output. Safe.
- **`CodeBlock.tsx:24`**: `dangerouslySetInnerHTML={{ __html: highlighted }}` — same hljs path. Safe.
- **Link preview SSRF via redirect (MEDIUM, FIXED)**: `link-preview-service.ts` now uses `redirect: "manual"` and validates each Location header via `fetchWithRedirectValidation()`. Confirmed fixed at line 265.
- **`sql.raw()` with `days` param (LOW, FIXED)**: `apps/gateway/src/modules/agents/activity-service.ts:95` now uses `sql\`NOW() - (${days} \* INTERVAL '1 day')\`` (Drizzle parameterized). No raw string interpolation.
- **`username` ReDoS risk (LOW)**: `apps/web/src/hooks/useAudioNotifications.ts:84` — `new RegExp(\`@${username}\\b...\`, "i")`where`username`comes from authenticated user's own profile. Only runs client-side,`\b` anchoring is safe for typical usernames; NOT exploitable externally.
- **`Content-Disposition` header injection** — MEDIUM: `files/routes.ts:131`, `soundboard/routes.ts:179`, `feedback/routes.ts:363`, `feedback/routes.ts:550` all set `filename="${filename}"` without sanitizing double quotes or newlines in the filename. A stored filename with `\r\n` chars would inject headers. Fix: use `filename*=UTF-8''${encodeURIComponent(filename)}` (RFC 5987) or strip `"` and `\r\n` from filename before interpolation.
- `pnpm audit`: zero known vulnerabilities (Apr 2026).
- `eval()` only appears as `redis.eval()` (Lua scripts, not user-controllable). `new Function()`, `child_process`, prototype pollution: not found in runtime code.
- `SvgRecordingModal.tsx`: calls `sanitizeSVG()` before innerHTML — confirmed safe.
- Admin search schema: both `userListSchema` and `serverListSchema` have `.max(200)` — confirmed fixed.
- `body-limit` middleware: checks Content-Length header only (not actual body size for chunked encoding). Bun's `maxRequestBodySize: 26MB` is the true enforcement at transport layer. Both are consistent.
- CSRF exempt paths in public gateway: `/api/v1/internal`, `/api/v1/webhooks`, `/ws` — all justified (internal service, webhook ingest with token-in-URL auth, WebSocket upgrade).
- `updateUser` self-modification guard — FIXED (confirmed in service.ts:591): checks `adminId === targetUserId` and returns INVALID_REQUEST.
- `userIdParamSchema` for PATCH/DELETE /users/:id — FIXED: `z.object({ id: z.string().uuid() })` used at line 116-118.
- Admin gateway login: does NOT check suspension in the JWT `access` token — only at login time. A suspended admin who has a valid unexpired access token can still reach `globalAdminMiddleware` (which checks DB+revocation but not suspension field). LOW risk due to Redis revocation being set on suspension.
- `getClientIp()`: validates IP format via regex; falls back to "unknown" string if no valid IP found. Rate limit key becomes `ratelimit:unknown:login` if behind a proxy with no forwarded header — all "unknown" clients share one bucket. MEDIUM: shared rate-limit key for clients with no valid IP header (e.g., direct connections or misconfigured proxy). Affects login, register, resend-verification rate limits.

### Confirmed Safe in Apr 2026 Full Scan

- Auth cookies: httpOnly, secure (prod), sameSite=strict (prod). Correct.
- CSRF middleware: uses `crypto.timingSafeEqual` on Buffer forms of tokens after checking equal length. Safe.
- JWT: HS256 with jose library, type=access enforced in both gateways, revocation list checked in global-admin paths.
- Permission projections: `recomputePermissionProjections` called on role creates/updates, member role changes, and channel override changes. Coverage complete.
- Auth gate: `AUTH_GATE_MODE` defaults to "enforce" (not "warn") — routes without explicit auth resolution return 403.
- No tokens in response bodies from public gateway login/refresh (verified: routes.ts returns only `{ user, expiresIn }` and `{ expiresIn }`).
- WebSocket: 256KB message size limit, Zod validation on all message types, origin check at upgrade, API token `ws:connect` scope enforced.

### Crypto, Privacy & Supply Chain Audit (Apr 2026)

- [Full audit](project_crypto_privacy_supply_chain_apr2026.md) — jose override confirmed effective (6.2.2 only), pnpm audit 0 vulns, Argon2id correct, CSPRNG throughout. Key NEW findings: LiveKit webhook JWT no algorithm restriction (HIGH); verification token stored plaintext (MEDIUM); create-admin.ts broken import (LOW); 8 prod Docker images lack digest pins (MEDIUM); login_history/global_activity_logs unbounded (LOW); no user self-delete/data-export endpoint.

### WebSocket & Real-Time Security Audit (Apr 2026)

Reviewed `ws/websocket-handler.ts`, `ws/connection-manager.ts`, `ws/rate-limiter.ts`, `ws/ws-validation.ts`,
all `ws/*-handlers.ts`, `platform/pubsub.ts`, `platform/nonceDedup.ts`, `platform/livekit.ts`,
`platform/livekit-webhook.ts`, `modules/voice/service.ts`, `modules/presence/service.ts`,
`modules/dms/service.ts`, `platform/redis.ts`, `modules/auth/routes.ts`.

#### High findings (NOT FIXED)

- **WS-001 Per-user eviction DoS**: `connection-manager.ts:210-222` — `addConnection()` unconditionally evicts any existing connection for a `userId`. An authenticated attacker who knows a target `userId` (public from message authors) can repeatedly open connections to keep the victim disconnected. Add a 5s reconnect throttle per `userId` before allowing eviction.
- **WS-002 Rate limiter is per-connection, not per-user**: `rate-limiter.ts:59` — `WeakMap<ServerWebSocket, RateLimiterState>` is bypassed by multi-connection clients. The single-connection constraint (WS-001) is the current guard. Add a Redis-backed per-`userId` aggregate bucket as a second layer.
- **RL-001 No rate limit on REST DM send/edit/delete**: `modules/dms/routes.ts` — zero rate limiting on any DM mutation route. WS path has 10/s hard bucket but REST path is unthrottled.
- **RL-003 No rate limit on public invite lookup**: `modules/invites/routes.ts:26-33` — `GET /api/v1/invites/:code` is fully public and unthrottled; invite codes are enumerable.

#### Medium findings (NOT FIXED)

- **WS-003 typing:start/stop checks server membership only**: `message-handlers.ts:257-259` — no channel-level VIEW_CHANNELS check; a denied user's typing indicator leaks to channel members.
- **WS-004 DM reaction add/remove skips participant check at handler level**: `dm-handlers.ts:284-290, 326-333` — unlike `handleDMTyping`, reactions call the service directly without explicit participant gate.
- **WS-005 effect/soundboard rate limit is non-atomic**: `effect-handlers.ts:55-67`, `soundboard-handlers.ts:33-44` — Redis EXISTS+SET is not atomic; use `checkRateLimitGeneric` Lua bucket instead.
- **WS-007 LiveKit token TTL is 1 hour**: `platform/livekit.ts:19` — banned/kicked users can reconnect to LiveKit directly for up to 1 hour. Reduce to 300s (5 min).
- **WS-008 componentInteraction fields record unbounded**: `ws-validation.ts:211-213` — no max key count on `fields` record. Add `.max(25)` key cap.
- **RL-002 No rate limit on message history GET**: `modules/messages/routes.ts` — `GET /channels/:channelId/messages` allows unlimited Postgres pagination.
- **OBS-003 No server-side logging of WS permission denials**: WS handlers return errors to clients but log nothing server-side; attack probing is invisible.
- **OBS-005 WS rate-limit violations not tracked in Prometheus**: `ws/rate-limiter.ts:211-215` — `rateLimitHitsTotal` counter not incremented on WS violations.
- **OBS-006 Server-scope audit logs omit IP address**: Most `createAuditLog` callers don't pass `metadata.ip`; moderation actions (kick, ban) lack IP forensics.

#### Confirmed Safe

- Origin check at WS upgrade; Bearer auth clients exempt (not ambient credential).
- `ws:connect` scope enforced for API tokens on WS upgrade.
- 256 KB message size limit before deserialization.
- Zod discriminated union on all WS message types.
- Per-connection soft/hard buckets with 5-violation close threshold.
- `ping` exempt from rate limiting.
- DM typing checks participant membership (`getConversation` at line 245).
- LiveKit webhook: JWT+SHA-256 body hash with `timingSafeEqual`.
- `broadcastToChannel` applies VIEW_CHANNELS and channel-override slow path.
- PERMISSION_CHANGE_TYPES correctly invalidates both perm and override caches.
- Presence `allowedUserIds` stripped before forwarding to clients.
- Audit log WS broadcast checks VIEW_AUDIT_LOG per-recipient.
- One Redis subscription per server (not per user).
- Nonce dedup uses unique-constraint DB table with race detection.
- `getClientIp()` in production returns null (not "unknown") when no valid IP header — callers fail-closed (confirmed fixed from prior audit note).

## Architecture Notes Relevant to Security Reviews

- Frontend stores use raw `fetch()` for auth endpoints (cookies/CSRF handled manually)
  and mix of raw `fetch()` and `apiFetch` helpers for other endpoints.
- Toast messages come from server JSON `body.message` field — rendered as React text nodes.
- Rate limit toast deduplication: 3s cooldown via module-level timestamp.
- OpenClaw plugin uses module-level singletons (`reconnectStates`, runtime singleton) —
  these are NOT reset between test runs unless explicitly cleared. Tests need teardown.
