---
name: Gateway API Security Audit (Apr 2026)
description: Full permission enforcement and API security audit of both public and admin gateways
type: project
---

Comprehensive audit of apps/gateway and apps/admin-gateway covering CORS, CSRF, rate limiting, permission enforcement, WebSocket auth, and route security.

**Why:** Requested as a full monorepo API security scan before release.

**How to apply:** Reference findings before merging changes to modules covered below.

## Key Findings (Apr 2026)

### MISSING: PATCH /servers/:serverId/settings/agents has no requireScope middleware

- `apps/gateway/src/modules/agents/profile-routes.ts:161` — route accepts any authenticated token (JWT or API token). `requireScope` is only on POST/PATCH/DELETE for agents themselves, but NOT on settings update. Service enforces MANAGE_AGENTS DB permission, but any API token (any scope) can attempt the call and get the DB check. Should add `requireScope("agents:manage")` for consistency with other agent management routes.

### INFO: Tokens returned in login/verify-email/refresh response bodies (TODO comment)

- `apps/gateway/src/modules/auth/routes.ts:161, 260, 314` — raw accessToken + refreshToken still included in JSON bodies with a TODO comment for migration. Tokens are also already in httpOnly cookies. Response body tokens could be logged by intermediaries.

### INFO: GET /agents/:userId/activity has no membership/authorization check

- `apps/gateway/src/modules/agents/status-routes.ts:137-157` — any authenticated user can read any agent's activity feed by userId. No server membership check. Intentional per comment but worth noting.

### OK: File upload rate limit configured but not called in routes

- `RATE_LIMITS.fileUpload = {30/min}` defined in `platform/redis.ts:23` but the file upload route (`modules/files/routes.ts`) does NOT call `checkRateLimitGeneric`. Rate limiting for file upload is NOT enforced at the route level (only at service layer via settings).

### OK: Body limit enforcement

- Global `bodyLimit()` (1MB default) applied at app level. No per-route override for multipart file uploads — Content-Length check rejects oversized requests early.

### OK: CORS config

- Both gateways restrict origins to env-configured list. No wildcard. Correct null return on unknown origin.

### OK: Admin gateway — globalAdminMiddleware always queries DB, not just JWT flag

- `apps/admin-gateway/src/platform/global-admin-middleware.ts:84-90` — always does DB check regardless of JWT. Correct behavior.

### OK: CSRF middleware

- Uses character-by-character XOR constant-time comparison. Bearer cmc\_ tokens exempt in public gateway. Admin gateway has `exemptApiTokens: false`.

### OK: WebSocket authentication

- Origin validated at upgrade time. Token verified (JWT or API token) before WSData set. Connection rejected with 4001 if no userId.
