# Admin Gateway (apps/admin-gateway) {#admin-gateway}

VPN-only API gateway for admin operations. Shares security-critical platform code with the public gateway via `packages/gateway-shared`.

## Overview

Standalone Hono/Bun application serving admin-specific REST endpoints. Deployed behind a VPN, separate from the public-facing gateway. Extracted from the main gateway as part of F055.

## Modules

| Module   | Path                    | Purpose                                                                |
| -------- | ----------------------- | ---------------------------------------------------------------------- |
| Admin    | `src/modules/admin/`    | Dashboard stats, user/server management, audit logs, platform settings |
| Auth     | `src/modules/auth/`     | Admin login/session management                                         |
| Feedback | `src/modules/feedback/` | Report management (F031)                                               |

## Platform Layer

Security middleware imported from `@commune/gateway-shared`:

- JWT verification and token handling
- CSRF protection
- Rate limiting
- Security headers
- Cookie configuration

Admin-specific middleware in `src/platform/`:

- `auth-middleware.ts` — Token verification for admin sessions
- `global-admin-middleware.ts` — Enforces global admin role on all routes
- `api-key-middleware.ts` — Static API key auth for IaC/programmatic access (set `ADMIN_API_KEY` env var)
- `bootstrap.ts` — Auto-creates first admin user from `ADMIN_BOOTSTRAP_*` env vars at startup

## Route Security Enforcement

The admin gateway uses the same dual-layer route security as the public gateway:

1. **Runtime `authGate`** — shared middleware from `@commune/gateway-shared`. Every route must explicitly resolve auth (`authMiddleware`, `globalAdminMiddleware`, or `markPublic()`). Unresolved routes return 403 in production.

2. **Build-time policy manifest** — `src/platform/route-security.ts` declares a `RouteSecurityPolicy` for every mounted route. Validated by `scripts/validate-admin-route-security.ts`, which runs as part of `pnpm lint`. Catches missing policies, orphaned policies, and structural violations (e.g., a public route without a rationale, or an authenticated route with `auth: "none"`).

When adding a new admin route, add a policy entry to `route-security.ts` — `pnpm lint` will fail otherwise.

## Key Differences from Public Gateway

| Aspect           | Public Gateway            | Admin Gateway                       |
| ---------------- | ------------------------- | ----------------------------------- |
| Deployment       | Public internet           | VPN-only                            |
| Auth requirement | Any authenticated user    | Global admin role required          |
| Auth methods     | JWT + API tokens (`cmc_`) | JWT + static API key (`adminkey_`)  |
| WebSocket        | Yes (real-time events)    | No                                  |
| Voice/LiveKit    | Yes                       | No                                  |
| Shared platform  | `@commune/gateway-shared` | `@commune/gateway-shared`           |
| IaC support      | No                        | Yes (API key auth + auto-bootstrap) |

## REST API

```typescript
// Base URL: /api/v1 (port 3005)

// Auth (JWT + CSRF protection)
// All responses set httpOnly JWT cookies. CSRF token in response cookies for state-changing ops.
POST   /auth/login                → { user: AdminUser, expiresIn: number }
       // Body: { email: string, password: string }
       // Returns user only if global_admins table has active (non-revoked) entry for user_id
POST   /auth/refresh              → { user: AdminUser, expiresIn: number }
       // Rotates JWT token, re-verifies admin status
POST   /auth/logout               → { success: boolean }
GET    /auth/csrf-token           → { csrfToken: string }

// User Management
GET    /admin/users               → { users: UserWithActivity[], total: number, hasMore: boolean }
       // Query: search?, verified?, suspended?, admin?, limit? (max 100, default 20), offset?
       // Returns: id, username, displayName, email, emailVerified, suspendedAt, suspendedUntil,
       //   isGlobalAdmin, lastLoginAt, loginCount, serverCount
       // Rate limit: 20 requests per 60 seconds
POST   /admin/users               → { user: AdminUserInfo, ... }
       // Body: { email: string, username: string, password: string, grantGlobalAdmin?: boolean }
       // Creates new user (password is plaintext, server hashes before storing)
       // Rate limit: 10 requests per 60 seconds
GET    /admin/users/:id           → { user: AdminUserInfo, activity: UserActivity[], serverCount: number }
       // Fetch single user with activity history (last 20 logins/actions) and server membership count
PATCH  /admin/users/:id           → { user: AdminUserInfo }
       // Body: { email?, username?, displayName?, password? }
       // Update user profile (IaC-friendly for programmatic changes)
       // Rate limit: 10 requests per 60 seconds
DELETE /admin/users/:id           → { success: boolean }
       // Cascade delete user: removes from all servers, suspensions, admin roles, activity logs
       // Rate limit: 10 requests per 60 seconds

// User Suspension
PATCH  /admin/users/:id/suspend   → { suspension: UserSuspension }
       // Body: { reason: string, expiresAt?: ISO8601_datetime }
       // Sets suspendedAt, optionally suspendedUntil. Permanent if no expiresAt.
       // Rate limit: 10 requests per 60 seconds
PATCH  /admin/users/:id/unsuspend → { success: boolean }
       // Clears suspendedAt and suspendedUntil, user can login again
       // Rate limit: 10 requests per 60 seconds

// Password Management
POST   /admin/users/:id/force-reset → { success: boolean }
       // Body: { reason?: string }
       // Sets passwordResetRequired flag (user must change password at next login)
       // Rate limit: 10 requests per 60 seconds

// Global Admin Management
POST   /admin/users/:id/grant-admin  → { globalAdmin: GlobalAdmin } (201)
       // Creates entry in global_admins table (grants platform-wide admin privileges)
       // Rate limit: 5 requests per 300 seconds
DELETE /admin/users/:id/revoke-admin → { success: boolean }
       // Sets revokedAt in global_admins table (soft-delete, preserves audit trail)
       // Rate limit: 5 requests per 300 seconds

// Server Management
GET    /admin/servers             → { servers: ServerSummary[], total: number, hasMore: boolean }
       // Query: search?, limit? (max 100, default 20), offset?
       // Returns: id, name, iconUrl, createdAt, memberCount, channelCount
       // Rate limit: 30 requests per 60 seconds
DELETE /admin/servers/:id         → { deleted: boolean }
       // Cascade delete server: removes all channels, messages, members, invites

// Platform Stats & Activity
GET    /admin/stats               → { stats: PlatformStats }
       // Returns: userCount, serverCount, totalChannels, totalMessages, totalStorage, activeUsers24h, etc.
       // Rate limit: 30 requests per 60 seconds
GET    /admin/activity            → { logs: GlobalActivityLog[], total: number, hasMore: boolean }
       // Query: actionType?, dateFrom?, dateTo?, limit? (max 200, default 50), offset?
       // Returns audit trail: user_id, action, target_id, target_type, adminId, reason, ip, createdAt
       // Rate limit: 30 requests per 60 seconds

// Platform Settings (F053)
GET    /admin/settings            → { settings: PlatformSettings, _overrides?: { registrationEnabled? } }
       // Returns: maxScreenShareQuality, fileUploadMaxSizeMb, registrationEnabled, etc.
       // _overrides shows env-locked settings (e.g., REGISTRATION_ENABLED=false overrides DB)
       // Rate limit: 30 requests per 60 seconds
PATCH  /admin/settings            → { settings: PlatformSettings }
       // Body: { maxScreenShareQuality?, fileUploadMaxSizeMb?, registrationEnabled? }
       // Updates platform-wide configuration (unless locked by env var)
       // Rate limit: 10 requests per 60 seconds

// Feedback Management (F031)
GET    /feedback                  → { reports: FeedbackReportListItem[], total: number, hasMore: boolean }
       // Query: type? (bug|feature), status? (open|in_review|planned|in_progress|resolved|wont_fix),
       //   severity? (critical|high|medium|low), assigneeId?, reporterId?, search?,
       //   limit? (max 100, default 20), offset?, sortBy? (created_at|updated_at|status, default: created_at),
       //   sortOrder? (asc|desc, default: desc)
       // Rate limit: 60 requests per 60 seconds
GET    /feedback/stats            → { stats: FeedbackStats }
       // Returns: counts by type, status, severity; open/critical counts; resolution time metrics
       // Rate limit: 30 requests per 60 seconds
GET    /feedback/assignees        → { assignees: AdminUserInfo[] }
       // Returns list of global admins (who can be assigned feedback)
       // Rate limit: 30 requests per 60 seconds
GET    /feedback/export           → { attachment: file }
       // Query: format? (markdown|json, default: markdown), type?, status?, severity?,
       //   dateFrom?, dateTo?
       // Returns CSV or JSON export with filename header
       // Rate limit: 5 requests per 60 seconds
GET    /feedback/attachments/:attachmentId/content → { content: file }
       // Streams attachment content (S3 file) with correct MIME type and filename
GET    /feedback/:id              → { report: FeedbackReportWithDetails }
       // Fetch single feedback report with full details, comments, attachments
PATCH  /feedback/:id              → { report: FeedbackReportWithDetails }
       // Body: { status?, assigneeId?, adminNotes?, resolution? }
       // Update report status, assign to admin, add notes, mark resolved
       // Rate limit: 30 requests per 60 seconds
DELETE /feedback/:id              → { success: boolean }
       // Soft-delete feedback report (preserves data, marks deleted_at)
       // Rate limit: 10 requests per 60 seconds
```

## Rate Limits

All admin API endpoints are rate limited per user or API key:

| Endpoint Type       | Limit                     | Window | Identifier                                               |
| ------------------- | ------------------------- | ------ | -------------------------------------------------------- |
| User list/search    | 20/60s                    | 60s    | `admin:list_users:{id}`                                  |
| User create         | 10/60s                    | 60s    | `admin:create_user:{id}`                                 |
| User actions        | 10/60s                    | 60s    | `admin:user_action:{id}`                                 |
| Grant/revoke admin  | 5/300s                    | 300s   | `admin:grant_admin:{id}`                                 |
| Server list         | 30/60s                    | 60s    | `admin:list_servers:{id}`                                |
| Stats/activity      | 30/60s                    | 60s    | `admin:stats:{id}` / `admin:activity:{id}`               |
| Settings read/write | 30/60s read, 10/60s write | 60s    | `admin:settings_read:{id}` / `admin:settings_write:{id}` |
| Feedback list       | 60/60s                    | 60s    | `admin:feedback:list:{id}`                               |
| Feedback update     | 30/60s                    | 60s    | `admin:feedback:update:{id}`                             |
| Feedback export     | 5/60s                     | 60s    | `admin:feedback:export:{id}`                             |

For API key auth: rate limit ID is the API key identifier (e.g., `adminkey_abc123`).
For JWT auth: rate limit ID is the authenticated user ID.

## Environment Variables

| Variable                   | Default                 | Purpose                                                  |
| -------------------------- | ----------------------- | -------------------------------------------------------- |
| `ADMIN_PORT`               | `3005`                  | Server port                                              |
| `ADMIN_ALLOWED_ORIGINS`    | `http://localhost:5174` | CORS allowed origins                                     |
| `JWT_SECRET`               | dev fallback            | JWT signing secret (shared with main gateway)            |
| `DATABASE_URL`             | —                       | PostgreSQL connection (shared DB)                        |
| `REDIS_URL`                | —                       | Redis connection (shared instance)                       |
| `ADMIN_API_KEY`            | (disabled)              | Static secret for IaC programmatic access (min 32 chars) |
| `ADMIN_BOOTSTRAP_EMAIL`    | (disabled)              | Email for auto-created first admin (all 3 must be set)   |
| `ADMIN_BOOTSTRAP_USERNAME` | (disabled)              | Username for auto-created first admin                    |
| `ADMIN_BOOTSTRAP_PASSWORD` | (disabled)              | Password for auto-created first admin                    |

## References

- [ADR-013: Gateway-Shared Package](../../adr/013-gateway-shared-package.md)
- [Gateway Component](gateway.md) (public gateway)
