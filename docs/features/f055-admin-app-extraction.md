# Feature: Admin App Extraction

**ID**: F055 | **Status**: 📋 Ready | **Priority**: P1 | **Size**: L

## What

Extract all admin functionality (dashboard, user management, server management, activity logs, reports, settings) from the public-facing web app and gateway into standalone applications: `apps/admin` (React frontend) and `apps/admin-gateway` (Hono API server). The admin app runs on its own port and can be deployed behind a VPN, ensuring admin APIs (user creation, suspension, privilege management) are never exposed to the public internet.

## Why

Security isolation. Currently, admin API endpoints (create users, suspend users, grant admin privileges) are served by the same gateway that handles public traffic. Even though they're protected by middleware, network-level isolation is a stronger security boundary. Deploying the admin app behind a VPN means these sensitive endpoints aren't reachable from the public internet at all, providing defense in depth.

## Acceptance Criteria

### Admin Gateway (`apps/admin-gateway`)

- [ ] New Hono server on its own port (e.g., 3005) with all admin API routes
- [ ] Reuses existing JWT auth (same DB, same tokens, checks `isGlobalAdmin`)
- [ ] All admin routes from `apps/gateway/src/modules/admin/` moved here
- [ ] Admin feedback routes moved here
- [ ] Platform settings routes moved here
- [ ] Rate limiting preserved on all endpoints
- [ ] Audit logging preserved for all admin actions
- [ ] CSRF protection enabled
- [ ] Health check endpoint for VPN/load balancer monitoring

### Admin Frontend (`apps/admin`)

- [ ] New React app with all admin pages (Dashboard, Users, Servers, Activity, Admins, Reports, Settings)
- [ ] Own Hono RPC client pointing to admin-gateway
- [ ] Own auth flow (login page, JWT validation, `isGlobalAdmin` check)
- [ ] All admin components, stores, styles moved from `apps/web`
- [ ] Design system tokens imported from `packages/design-system`

### Main App Cleanup (`apps/web` + `apps/gateway`)

- [ ] All admin pages, components, stores removed from `apps/web`
- [ ] All admin routes removed from `apps/gateway`
- [ ] `globalAdminMiddleware` removed from gateway (keep only in admin-gateway)
- [ ] Admin button removed from ServerList sidebar
- [ ] `ProtectedRoute requireGlobalAdmin` usage removed
- [ ] No admin-related imports remain in web app bundle
- [ ] `isGlobalAdmin` flag still present in JWT (used by permission system for server-level admin override)

### Shared Code

- [ ] `packages/types/src/admin/` remains shared — used by both admin-gateway and for permission checks
- [ ] `packages/db` schema unchanged — admin tables used by admin-gateway
- [ ] Permission inheritance (`isGlobalAdmin` → ADMINISTRATOR in all servers) still works via main gateway

## Technical Approach

### Components Affected

| Component                | Change    | Details                                                      |
| ------------------------ | --------- | ------------------------------------------------------------ |
| `apps/admin`             | New       | React app — admin frontend                                   |
| `apps/admin-gateway`     | New       | Hono API server — admin backend                              |
| `apps/web`               | Modify    | Remove all admin pages, components, store, routes            |
| `apps/gateway`           | Modify    | Remove admin module, admin feedback routes, admin middleware |
| `packages/types`         | No change | Admin types stay shared                                      |
| `packages/db`            | No change | Schema unchanged                                             |
| `packages/design-system` | No change | Consumed by admin app                                        |

### Interface Contract

```typescript
// apps/admin-gateway — same API shape as current admin routes
// All routes under /api/v1/admin/* move here unchanged

// Admin gateway exports its own AppType for typed RPC
export type AdminAppType = typeof adminApp;

// apps/admin — own RPC client
// import { adminApi } from "../lib/rpc";
// adminApi.api.v1.admin.users.$get(...)
```

### Data Changes

No database changes. No migrations needed. The admin-gateway connects to the same PostgreSQL and Redis instances.

## Test Cases

### Functional

| Scenario                 | Given                        | When                                     | Then                                 |
| ------------------------ | ---------------------------- | ---------------------------------------- | ------------------------------------ |
| Admin login              | Valid admin credentials      | POST /api/v1/auth/login on admin-gateway | JWT with isGlobalAdmin=true returned |
| Non-admin login rejected | Valid non-admin credentials  | POST /api/v1/auth/login on admin-gateway | 403 — not a global admin             |
| User CRUD                | Logged-in admin on admin app | Create/suspend/unsuspend user            | Operations succeed, audit logged     |
| Main gateway clean       | Public user                  | GET /api/v1/admin/\* on main gateway     | 404 — route doesn't exist            |

### Integration

| Scenario                                   | Services Involved        | Assertion                                                                    |
| ------------------------------------------ | ------------------------ | ---------------------------------------------------------------------------- |
| Suspend user via admin, login via main app | admin-gateway, gateway   | User suspended in DB, sessions invalidated, login blocked on main gateway    |
| Grant admin via admin app                  | admin-gateway, DB, Redis | New admin can access admin app, permission inheritance works on main gateway |
| Platform stats                             | admin-gateway, DB        | Stats endpoint returns correct counts from shared DB                         |

### Security

| Scenario                      | Attack Vector                             | Expected Response            |
| ----------------------------- | ----------------------------------------- | ---------------------------- |
| Admin routes on main gateway  | GET /api/v1/admin/users on public gateway | 404 (route removed entirely) |
| Unauthenticated admin-gateway | No auth cookie on admin-gateway           | 401                          |
| Non-admin on admin-gateway    | Regular user JWT on admin-gateway         | 403                          |
| CSRF on admin-gateway         | Missing CSRF token                        | 403                          |

### Performance

| Scenario              | Structural Assertion                                |
| --------------------- | --------------------------------------------------- |
| Main gateway bundle   | No admin service code included — smaller binary     |
| Admin gateway startup | Starts independently, health check responds < 100ms |

## Dependencies

- **Requires**: F020 (Global Admin System — the feature being extracted)
- **Blocks**: None

## Open Questions

- [ ] Should the admin app have its own Docker container in docker-compose, or share the existing one with a different entrypoint?
- [ ] Should there be a shared `packages/admin-shared` for any code that both the admin frontend and admin gateway need (e.g., validation schemas)?
