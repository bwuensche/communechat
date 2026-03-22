---
name: F052 Security Findings
description: Security findings from F052 Server & Platform Settings review (2026-03-22)
type: project
---

# F052 Security Findings

**Date**: 2026-03-22

## Key Findings

### INFO: GET /servers/:id/settings has no membership check

- File: `apps/gateway/src/modules/servers/routes.ts:302`
- Any authenticated user can read any server's settings by guessing a server ID.
- Settings are non-sensitive (quality caps, upload toggle) — author considered this acceptable.
- **Why:** Server settings contain only operational limits, no sensitive data.
- **How to apply:** Flag if sensitive fields are ever added to ServerSettings.

### MEDIUM: No rate limit on PATCH /servers/:id/settings

- File: `apps/gateway/src/modules/servers/routes.ts:323`
- No rate limiting guard on the settings PATCH. An authenticated server owner could hammer the endpoint.
- Owner-only restriction reduces blast radius significantly.
- **How to apply:** Recommend adding rateLimit() if DoS concern arises.

### MEDIUM: No rate limit on GET/PATCH /admin/settings

- File: `apps/gateway/src/modules/admin/routes.ts:797-850`
- Both platform settings endpoints lack rate limiting, unlike every other admin endpoint.
- Protected by globalAdminMiddleware so attacker must already be admin.

### INFO: Activity log leaks full previous/updated settings diff

- File: `apps/gateway/src/modules/admin/settings-service.ts:94`
- logActivity called with `{ previous: current, updated }` — stores entire settings objects.
- Acceptable for admin audit trail, but worth noting if settings ever contain sensitive values.

### INFO: updatePlatformSettings has a TOCTOU window

- File: `apps/gateway/src/modules/admin/settings-service.ts:56-82`
- Read-then-write is not atomic. Two concurrent PATCH requests could lose one update.
- Low risk in practice (platform settings change infrequently; requires admin access).
- Related to L026 pattern (hgetall+hset not atomic).

### PASSED: CSRF protection present on both PATCH endpoints

- Frontend correctly sends X-CSRF-Token header via getCsrfToken() / CSRF_HEADER_NAME pattern.
- globalAdminMiddleware does NOT bypass CSRF (only Bearer cmc\_ tokens bypass it).

### PASSED: Server settings PATCH uses strict Zod enum for quality values

- No arbitrary string can be injected for maxScreenShareQuality.

### PASSED: File upload enforcement checks BOTH server and platform limits correctly

- `files/service.ts` takes Math.min(serverLimit, platformLimit).
- Checked BEFORE validateFile(), so limits are enforced in the right order.

### PASSED: Screen share enforcement correctly fails-closed

- voice/service.ts line 502: if serverSettingsResult.ok && !screenShareEnabled → err
- If settings lookup fails (Redis down etc.), the check is skipped (fails open for screenshare enable check).
- **Note**: The fail-open behavior is on the "is enabled" check only; quality capping has its own fallback.
