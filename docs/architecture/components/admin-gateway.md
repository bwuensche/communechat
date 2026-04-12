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

## References

- [ADR-013: Gateway-Shared Package](../../adr/013-gateway-shared-package.md)
- [Gateway Component](gateway.md) (public gateway)
