# Plan: F055 - Admin App Extraction

**Author**: Lead + Architect Agent | **Created**: 2026-04-11 | **Status**: ✅ Completed

## Overview

Extract all admin functionality from the public-facing web app and gateway into standalone `apps/admin` (React) and `apps/admin-gateway` (Hono/Bun) applications. Enables VPN-only deployment of admin interfaces so sensitive APIs are never publicly accessible. Shared platform code (JWT, CSRF, rate limiting) goes into a new `packages/gateway-shared` package.

## Prerequisites

Before implementing, complete these steps:

- [x] Read feature spec: [docs/features/f055-admin-app-extraction.md](../features/f055-admin-app-extraction.md)
- [x] Read relevant architecture: [docs/architecture/components/admin-gateway.md](../architecture/components/admin-gateway.md)
- [x] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues
- [x] Verify dependencies are complete: F020 (Global Admin System) ✅ Done

## Approach

### Option A: Shared Package + Full Extraction (Recommended)

**Description**: Extract shared gateway platform code into `packages/gateway-shared`, create new admin apps consuming it, then remove admin code from the main apps. Both gateways coexist during migration.

**Pros**:

- Single source of truth for security-critical code (JWT, CSRF, rate limiting)
- Both gateways can run simultaneously during development/testing
- Clean separation — no cross-app imports

**Cons**:

- More upfront work to create the shared package
- Need to maintain another package

**Effort**: L

### Option B: Duplicate Platform Code

**Description**: Copy needed platform files directly into admin-gateway.

**Why not chosen**: Security-critical code (JWT verification, CSRF) would exist in two places. Bug fixes in one wouldn't propagate to the other. Unacceptable for auth code.

### Option C: Cross-App Imports

**Description**: Import from `apps/gateway/src/platform/` directly in admin-gateway.

**Why not chosen**: `apps/` entries are leaf nodes in pnpm workspaces. Declaring gateway as a dependency of admin-gateway pulls its entire dependency tree and creates circular concerns.

## Implementation Steps

### Phase 1: Shared Package — `packages/gateway-shared` (Lead)

1. [ ] Create `packages/gateway-shared/` package structure
   - **Files**: `packages/gateway-shared/package.json`, `tsconfig.json`, `src/index.ts`
   - **Details**: Package name `@commune/gateway-shared`, exports shared platform utilities

2. [ ] Move shared platform files into the package
   - **Files to extract from `apps/gateway/src/platform/`**:
     - `jwt.ts` — token verification/generation
     - `cookies.ts` — cookie parsing, CSRF cookie handling
     - `csrf.ts` — CSRF middleware
     - `route-helpers.ts` — `serviceError()`, `getErrorStatus()`
     - `data-helpers.ts` — common query helpers
     - `global-admin-middleware.ts` — admin auth gate
     - `security-headers.ts` — response headers
     - `body-limit.ts` — request size limits
   - **Also extract from `apps/gateway/src/`**:
     - `logger.ts` — Pino logger
     - Rate limiting utilities
   - **Details**: Keep originals in gateway as re-exports from `@commune/gateway-shared` to avoid breaking existing imports

3. [ ] Update `apps/gateway` imports to use re-exports
   - **Files**: `apps/gateway/src/platform/*.ts` (convert to re-exports)
   - **Details**: `export { verifyToken, generateToken } from "@commune/gateway-shared"`

4. [ ] Verify existing gateway tests still pass
   - **Details**: `pnpm test --filter=gateway`

### Phase 2: Admin Gateway — `apps/admin-gateway` (Backend Agent)

5. [ ] Scaffold `apps/admin-gateway/` with Hono + Bun
   - **Files**: `apps/admin-gateway/package.json`, `tsconfig.json`, `src/index.ts`
   - **Details**: Port 3005, imports `@commune/gateway-shared`, `@commune/db`, `@commune/types`

6. [ ] Add auth routes (login, refresh, CSRF token)
   - **Files**: `apps/admin-gateway/src/modules/auth/routes.ts`
   - **Details**: Thin auth routes that validate credentials AND check `isGlobalAdmin`. Non-admins get 403 at login. Sets cookies on admin-gateway's origin.

7. [ ] Move admin module (routes + services)
   - **Files**: `apps/admin-gateway/src/modules/admin/routes.ts`, `service.ts`, `settings-service.ts`, `audit-routes.ts`, `audit-service.ts`
   - **Details**: Copy from `apps/gateway/src/modules/admin/`, update imports to use `@commune/gateway-shared`

8. [ ] Move admin feedback routes
   - **Files**: `apps/admin-gateway/src/modules/feedback/routes.ts`, `feedback-service.ts`
   - **Details**: Admin feedback management routes

9. [ ] Configure CORS for admin frontend origin
   - **Files**: `apps/admin-gateway/src/index.ts`
   - **Details**: Allow `http://localhost:5174` (dev) and configurable production URL via env var

10. [ ] Add health check endpoint
    - **Files**: `apps/admin-gateway/src/index.ts`
    - **Details**: `GET /health` — returns 200 for VPN/load balancer monitoring

11. [ ] Add to monorepo configuration
    - **Files**: `turbo.json`, root `package.json` (workspaces), `docker-compose.yml`
    - **Details**: New Docker service `admin-gateway` on port 3005

### Phase 3: Admin Frontend — `apps/admin` (Frontend Agent)

12. [ ] Scaffold `apps/admin/` with Vite + React
    - **Files**: `apps/admin/package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.tsx`
    - **Details**: Port 5174, same build setup as `apps/web`

13. [ ] Create RPC client and auth utilities
    - **Files**: `apps/admin/src/lib/rpc.ts`, `apps/admin/src/lib/api.ts`
    - **Details**: Hono RPC client (`hc<AdminAppType>()`) pointing at admin-gateway

14. [ ] Create auth store and login page
    - **Files**: `apps/admin/src/stores/auth.ts`, `apps/admin/src/pages/Login.tsx`
    - **Details**: Minimal auth store (login, logout, refresh, isGlobalAdmin check). Login page styled with design system.

15. [ ] Move admin pages
    - **Files**: `apps/admin/src/pages/` — Dashboard.tsx, Users.tsx, Servers.tsx, Activity.tsx, Admins.tsx, Reports.tsx, Settings.tsx
    - **Details**: Copy from `apps/web/src/pages/Admin/`, update imports

16. [ ] Move admin components
    - **Files**: `apps/admin/src/components/` — AdminLayout.tsx, PlatformSettingsPage.tsx, visualizations/, ReportDetailSlideOver/, ExportReportsModal/
    - **Details**: Copy from `apps/web/src/components/Admin/`, update imports

17. [ ] Move admin stores
    - **Files**: `apps/admin/src/stores/admin.ts`, `apps/admin/src/stores/adminFeedback.ts`
    - **Details**: Copy from `apps/web/src/stores/`, update RPC client imports

18. [ ] Move admin styles
    - **Files**: `apps/admin/src/styles/`
    - **Details**: Copy Admin.css and related styles, import design system tokens

19. [ ] Set up routing (React Router)
    - **Files**: `apps/admin/src/App.tsx`
    - **Details**: All routes protected by auth check. Login page is the only public route.

20. [ ] Add to monorepo configuration
    - **Files**: `turbo.json`, `docker-compose.yml`
    - **Details**: New Docker service `admin` on port 5174

### Phase 4: Cleanup — Remove Admin from Main Apps (Lead)

21. [ ] Remove admin routes from main gateway
    - **Files**: `apps/gateway/src/index.ts`, delete `apps/gateway/src/modules/admin/`
    - **Details**: Remove admin route mounting, delete admin module directory

22. [ ] Remove admin feedback routes from gateway
    - **Files**: `apps/gateway/src/index.ts`
    - **Details**: Remove admin feedback route mounting

23. [ ] Remove `globalAdminMiddleware` from gateway
    - **Files**: Delete `apps/gateway/src/platform/global-admin-middleware.ts` (now in gateway-shared only)
    - **Details**: Gateway no longer needs admin middleware — but keep `isGlobalAdmin()` in permissions.ts for server permission inheritance

24. [ ] Remove admin pages and components from web app
    - **Files**: Delete `apps/web/src/pages/Admin/`, `apps/web/src/components/Admin/`
    - **Details**: Remove all admin UI code

25. [ ] Remove admin stores from web app
    - **Files**: Delete `apps/web/src/stores/admin.ts`, `apps/web/src/stores/adminFeedback.ts`

26. [ ] Remove admin routes from web app
    - **Files**: `apps/web/src/App.tsx`
    - **Details**: Remove `/admin/*` routes and lazy imports

27. [ ] Remove admin button from ServerList sidebar
    - **Files**: `apps/web/src/components/ServerList/ServerList.tsx`, `ServerList.module.css`
    - **Details**: Remove shield icon button and related styles

28. [ ] Clean up unused imports and ProtectedRoute admin prop usage
    - **Files**: `apps/web/src/components/auth/ProtectedRoute/ProtectedRoute.tsx`
    - **Details**: Remove `requireGlobalAdmin` prop if no longer used anywhere

### Phase 5: Wiring & Verification (Lead)

29. [ ] Update `AppType` export in gateway
    - **Files**: `apps/gateway/src/index.ts`
    - **Details**: Ensure removed admin routes don't break the RPC type chain

30. [ ] Run full test suite
    - **Details**: `pnpm test` across all packages

31. [ ] Run lint
    - **Details**: `pnpm lint`

32. [ ] Manual smoke test — admin app works end-to-end
    - **Details**: Login to admin app, verify all pages work, create a user, check audit log

33. [ ] Manual smoke test — main app has no admin traces
    - **Details**: Verify no admin routes respond, no admin UI visible, permission inheritance still works

## Test Strategy (TDD)

Tests are written as the first implementation artifact — before feature code.

### Test Scaffold Files

| File                                                          | Category                | Owner           |
| ------------------------------------------------------------- | ----------------------- | --------------- |
| `apps/admin-gateway/src/__integration__/admin-auth.test.ts`   | Functional, Security    | Lead → backend  |
| `apps/admin-gateway/src/__integration__/admin-routes.test.ts` | Functional, Integration | Lead → backend  |
| `apps/gateway/src/__integration__/admin-removed.test.ts`      | Security                | Lead            |
| `apps/admin/src/stores/auth.test.ts`                          | Functional              | Lead → frontend |

### Test Categories Applied

- [x] **Functional**: Admin login flow, CRUD operations via admin-gateway, store actions
- [x] **Integration**: Suspend user via admin-gateway → login blocked on main gateway
- [x] **Security**: Non-admin login rejected, admin routes return 404 on main gateway, CSRF validation
- [ ] **Performance**: N/A — no new query patterns

### Key Test Cases

**Functional**:

- [ ] Admin can login to admin-gateway and receive JWT
- [ ] Non-admin login returns 403 on admin-gateway
- [ ] All admin CRUD operations work via admin-gateway (users, servers, stats, activity)
- [ ] Admin store fetches data from admin-gateway RPC client

**Security**:

- [ ] `GET /api/v1/admin/users` on main gateway returns 404 (not 401/403)
- [ ] Unauthenticated request to admin-gateway returns 401
- [ ] Non-admin JWT on admin-gateway returns 403
- [ ] CSRF validation works on admin-gateway

**Integration**:

- [ ] Suspend user via admin-gateway → user's sessions invalidated → login fails on main gateway
- [ ] Grant admin via admin-gateway → new admin can login to admin app

### Agent Test Rules

- Agents receive their test file paths and must make pre-written tests pass
- Agents MAY add new tests for discovered edge cases
- Agents must NOT delete, comment out, or `.skip` any pre-written test

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [ ] `docs/features/f055-admin-app-extraction.md` - Update status, add implementation notes
- [ ] `docs/features/f020-global-admin.md` - Add note about extraction to separate app
- [ ] `docs/architecture/components/admin-gateway.md` - Add admin-gateway as new component
- [ ] `docs/architecture/COMPONENTS.md` - Add admin-gateway to index
- [ ] `docs/architecture/OVERVIEW.md` - Update architecture diagram to show admin apps
- [ ] `BACKLOG.md` - Mark F055 complete
- [ ] `WHATS_NEW.md` - Add entry
- [ ] Create ADR for code-sharing decision and cookie/CORS strategy

## Risks & Mitigations

| Risk                                             | Impact | Likelihood | Mitigation                                                                                                  |
| ------------------------------------------------ | ------ | ---------- | ----------------------------------------------------------------------------------------------------------- |
| Cookie/CORS mismatch between ports               | H      | H          | Admin-gateway has own auth routes; cookies scoped to its origin                                             |
| Auth middleware imports `modules/tokens/service` | M      | H          | Strip API token (`cmc_`) path from admin version — bots shouldn't hit admin APIs                            |
| CSRF exempt paths hardcoded                      | L      | M          | Admin-gateway defines its own exempt path list                                                              |
| Shared package changes break both gateways       | M      | L          | Shared package has its own tests; CI runs both gateway test suites                                          |
| `isGlobalAdmin` permission inheritance breaks    | H      | L          | Keep `isGlobalAdmin()` in main gateway's permissions.ts — it queries DB directly, doesn't need admin routes |

## Open Questions

- [x] Code sharing strategy? → `packages/gateway-shared` (approved by architect)
- [x] Cookie/auth approach? → Admin-gateway has own auth routes, own cookies
- [ ] Production domain setup? (e.g., `admin.commune.example` vs port-based) — defer to deployment phase

## Review Checklist

Before starting implementation, verify:

- [x] Approach aligns with feature spec acceptance criteria
- [x] All dependencies are identified and complete
- [x] Test strategy covers acceptance criteria
- [x] Documentation update list is complete
- [ ] No conflicts with existing ADRs
- [x] Design system rules followed (existing UI moves as-is)

---

## Execution Log

### Session 1 - 2026-04-11

**Completed**:

- Feature spec created and approved
- Architecture review completed
- Implementation plan created

**Next**:

- Plan approval → Phase 1 implementation
