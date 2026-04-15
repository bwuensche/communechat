# Admin App (apps/admin) {#admin}

Standalone React admin client for platform management. Deployed behind a VPN, separate from the main web app. Extracted from `apps/web` admin pages as part of F055.

## Overview

Dedicated admin interface with its own build, routing, and deployment. Communicates exclusively with the Admin Gateway (`apps/admin-gateway`). VPN-only deployment ensures admin operations are isolated from public access.

## Routes

```
/                     → Dashboard (stats, health, activity)
/users                → User management (search, suspend, grant admin)
/servers              → Server management
/activity             → Activity logs and audit trail
/admins               → Admin user management
/reports              → Feedback reports (F031)
/settings             → Platform settings
/login                → Admin authentication (only public route)
```

## State Management

Zustand stores in `src/stores/`:

| Store              | Purpose                                                                  |
| ------------------ | ------------------------------------------------------------------------ |
| `auth.ts`          | Admin authentication, login, logout, token refresh (12-min auto-refresh) |
| `admin.ts`         | User/server management, platform stats, activity logs, pagination        |
| `adminFeedback.ts` | Feedback reports, filters, sorting, report details, export functionality |
| `shortcuts.ts`     | Keyboard shortcuts state (show/hide modal)                               |

### Auth Store (`auth.ts`)

Manages admin session via httpOnly JWT cookies:

- `login(email, password)` — POST /auth/login, verifies global admin status server-side
- `logout()` — POST /auth/logout, clears cookies
- `refresh()` — POST /auth/refresh, rotates JWT (called auto every 12 minutes)
- `init()` — Called on app startup, restores session from cookies
- Auto-refresh interval: 12 minutes (tokens expire after ~15 minutes)

Stores:

- `user: AdminUser | null` — authenticated admin user object
- `isAuthenticated: boolean` — auth state
- `initializing: boolean` — app startup phase
- `loading: boolean` — login/logout in progress
- `error: string | null` — auth error message

### Admin Store (`admin.ts`)

Platform management state:

**Stats & Metrics**:

- `stats: PlatformStats | null` — user count, server count, channels, messages, active users
- `fetchStats()` — GET /admin/stats

**User Management**:

- `users: UserWithActivity[]` — paginated user list with activity metrics
- `usersTotal: number`, `usersLoading: boolean`, `usersError: string | null`
- `userSearchQuery: string`, `userFilters: { verified?, suspended?, admin? }`
- `userPage: number`, `userPageSize: number` (default 20)
- `searchUsers(query, filters?, page?)` — GET /admin/users with filters
- `suspendUser(userId, reason, expiresAt?)` — PATCH /admin/users/:id/suspend
- `unsuspendUser(userId)` — PATCH /admin/users/:id/unsuspend
- `forcePasswordReset(userId)` — POST /admin/users/:id/force-reset
- `createUser(email, username, password, grantAdmin?)` — POST /admin/users
- `grantAdmin(userId)` — POST /admin/users/:id/grant-admin
- `revokeAdmin(userId)` — DELETE /admin/users/:id/revoke-admin

**Server Management**:

- `servers: ServerSummary[]` — paginated server list with member/channel counts
- `serversTotal: number`, `serversLoading: boolean`, `serversError: string | null`
- `fetchServers(page?)` — GET /admin/servers

**Activity Logs**:

- `activityLogs: GlobalActivityLog[]` — platform audit trail
- `activityTotal: number`, `activityLoading: boolean`
- `activityPage: number`, `activityPageSize: number` (default 50)
- `fetchActivityLogs(page?, actionType?, dateFrom?, dateTo?)` — GET /admin/activity

### Feedback Store (`adminFeedback.ts`)

Report management state:

- `reports: FeedbackReportListItem[]` — paginated feedback reports
- `selectedReport: FeedbackReportWithDetails | null` — detail view
- `stats: FeedbackStats | null` — counts by status, severity, type
- `typeFilter: FeedbackType | null`, `statusFilter: FeedbackStatus | null`, `severityFilter: BugSeverity | null`
- `assigneeFilter: string | null`, `searchQuery: string`
- `sortBy: "created_at" | "updated_at" | "status"`, `sortOrder: "asc" | "desc"`
- `page: number`, `pageSize: number` (default 20)
- `assignees: Assignee[]` — list of global admins (for assignment)
- `fetchReports()` — GET /feedback with all filters
- `fetchReport(id)` — GET /feedback/:id
- `updateReport(id, status?, assigneeId?, adminNotes?, resolution?)` — PATCH /feedback/:id
- `deleteReport(id)` — DELETE /feedback/:id
- `exportReports(format, filters)` — GET /feedback/export
- `fetchStats()` — GET /feedback/stats
- `fetchAssignees()` — GET /feedback/assignees

## API Client

### RPC Client (`src/lib/rpc.ts`)

Typed Hono RPC client for admin-gateway API:

```typescript
import { api } from "../lib/rpc";
import type { AdminAppType } from "@commune/admin-gateway";

// Type-safe API calls with full IDE autocomplete
const users = await api.api.v1.admin.users.$get({ query: { limit: 20 } });
const report = await api.api.v1.feedback[":id"].$patch({
  json: { status: "resolved", adminNotes: "Fixed in v1.2" },
});
```

**Features**:

- Automatically includes httpOnly JWT cookies (`credentials: 'include'`)
- Injects CSRF token in X-CSRF-Token header for state-changing requests (POST/PATCH/DELETE)
- Reads CSRF token from `csrf_token` cookie

**Type Safety**:

- Imports `AdminAppType` from `@commune/admin-gateway` (admin gateway exports type)
- Full TypeScript inference on request/response bodies
- IDE autocomplete for all endpoints

**Exceptions**:

- File uploads (avatar, attachments) still use raw `fetch()` due to hono/client FormData limitation

### Helper Utilities (`src/lib/api-helpers.ts` & `src/lib/api.ts`)

- `getCsrfToken()` — reads CSRF token from cookie
- `handleIfRateLimited(response)` — throws RateLimitError on 429, shows toast
- `apiCall(fn, onSuccess?, onError?)` — wraps API calls with error handling
- `withLoading(store, actionKey, asyncFn)` — sets loading state during async operation

## Authentication Flow

1. **Startup**: App calls `useAuthStore.init()` → POST /auth/refresh with JWT cookie
2. **No Valid Session**: Redirect to `/login` page
3. **Login Form**: User enters email + password
4. **Server Verification**: POST /auth/login → server checks `global_admins` table
   - If not global admin: 401 response
   - If admin: returns `{ user, expiresIn }` and sets httpOnly JWT cookies
5. **Token Refresh**: Auto-refresh every 12 minutes (before 15-min expiration)
6. **Protected Routes**: All routes except `/login` require `isAuthenticated === true`
7. **Session Loss**: If token expires/refresh fails, redirect to login

## Key Components

| Component              | Purpose                           |
| ---------------------- | --------------------------------- |
| AdminLayout            | Sidebar navigation and page shell |
| PlatformSettingsPage   | Platform-wide configuration       |
| ReportDetailSlideOver  | Feedback report detail view       |
| ExportReportsModal     | Export reports to CSV/JSON        |
| ActivityTimeline       | Vertical event timeline           |
| KeyboardShortcutsModal | Admin keyboard shortcuts          |

## Key Differences from apps/web

| Aspect            | Admin App                         | Web App                   |
| ----------------- | --------------------------------- | ------------------------- |
| Routes            | Root-level (`/users`, `/servers`) | Prefixed (`/admin/users`) |
| Auth gateway      | Admin Gateway (port 3005, VPN)    | Main Gateway (port 3333)  |
| Auth methods      | JWT cookies only                  | JWT + API tokens          |
| RPC client        | `AdminAppType` from admin-gateway | Regular AppType           |
| Real-time support | No (REST-only)                    | Yes (WebSocket)           |
| Stores            | `auth`, `admin`, `adminFeedback`  | Multiple feature stores   |
| Token refresh     | 12-min interval                   | On-demand                 |
| Deployment        | VPN-only                          | Public internet           |

## References

- [Admin Gateway Component](admin-gateway.md)
- [Web App Component](web.md) (public web client)
- [Design System](../../../packages/design-system/DESIGN_SYSTEM.md) — same rules as apps/web
