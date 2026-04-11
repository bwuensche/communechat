# F020: Global Admin System

**Status**: ✅ Done | **Priority**: High | **Complexity**: High

**Feature**: Comprehensive platform-wide administration system with hidden admin dashboard, user management, server monitoring, and global audit logging.

## Overview

The Global Admin System provides platform administrators with comprehensive tools to manage users, servers, and monitor platform health. Global admins have:

- Access to a hidden `/admin` dashboard (visible only when logged in as admin)
- Automatic ADMINISTRATOR permission in all servers
- Ability to create users with immediate verification (skip email flow)
- Ability to promote/demote other global admins
- User suspension/ban capabilities (platform-wide)
- Password reset forcing (with session invalidation)
- Full activity audit logging of all admin actions
- Platform statistics and analytics
- Login activity monitoring

## Technical Architecture

### Database Schema (F020 Migration)

4 new tables track admin operations:

**global_admins** - Tracks global admin privileges

- `user_id` (PK): User with admin privileges
- `granted_by`: Who granted admin
- `granted_at`: When privileges were granted
- `revokedAt`: When revoked (soft-delete)
- `reason`: Why granted/revoked

**user_suspensions** - Tracks user bans/suspensions

- `id` (PK): Unique suspension record
- `user_id`: User being suspended
- `suspended_by`: Admin who suspended them
- `reason`: Why suspended (required)
- `expiresAt`: When suspension expires (null = permanent)
- `lifted_at`: When lifted (null = still active)
- `lifted_by`: Who lifted suspension

**global_activity_logs** - Audit trail of admin actions

- `id` (PK): Unique log entry
- `actor_id`: Admin who performed action
- `action_type`: Type of action (USER_SUSPENDED, ADMIN_GRANTED, etc.)
- `target_type`: What was affected (user, server, system)
- `target_id`: ID of affected entity
- `changes`: JSONB of what changed
- `metadata`: JSONB of additional context (reason, etc.)
- `ip_address`: Admin's IP address
- `user_agent`: Admin's user agent
- `created_at`: When action occurred

**user_login_history** - Tracks all login attempts

- `id` (PK): Unique login record
- `user_id`: User attempting login
- `ip_address`: Origin IP address
- `user_agent`: Client user agent
- `success`: Whether login succeeded
- `failure_reason`: Why it failed (INVALID_PASSWORD, ACCOUNT_SUSPENDED, etc.)
- `created_at`: When attempt occurred

**users table modifications**:

- `suspended_at`: When user was suspended (null = not suspended)
- `suspended_until`: When suspension expires (null = permanent)
- `email_verified_manually`: Set by admin to skip verification
- `password_reset_required`: Flag set by admin, checked at login

### Permission Inheritance

Global admins automatically have ADMINISTRATOR permission in all servers. This is implemented in the permission system:

```typescript
// In getUserServerPermissions()
if (await isGlobalAdmin(userId)) {
  return {
    permissions: Permissions.ADMINISTRATOR, // All bits set
    roleIds: [],
    highestPosition: 999999, // Higher than any server role
  };
}
```

### JWT Token Enhancement

Access tokens cache the admin flag for performance:

```typescript
{
  userId: string,
  type: 'access',
  isGlobalAdmin?: boolean  // Cached for perf, verified against Redis revocation list
}
```

When admin status is revoked, Redis revocation list invalidates the claim immediately (15min TTL).

### API Endpoints

All protected with `globalAdminMiddleware` and rate-limited:

**User Management**:

- `GET /api/v1/admin/users` - List users (searchable, filterable)
- `POST /api/v1/admin/users` - Create user with verification
- `GET /api/v1/admin/users/:id` - Get user details
- `PATCH /api/v1/admin/users/:id/suspend` - Suspend user
- `PATCH /api/v1/admin/users/:id/unsuspend` - Lift suspension
- `POST /api/v1/admin/users/:id/force-reset` - Force password reset
- `PATCH /api/v1/admin/users/:id` - Update user (email, username, displayName, password)
- `DELETE /api/v1/admin/users/:id` - Delete user (with last-admin protection)

**Admin Management**:

- `POST /api/v1/admin/users/:id/grant-admin` - Promote to global admin
- `DELETE /api/v1/admin/users/:id/revoke-admin` - Demote from admin

**Monitoring**:

- `GET /api/v1/admin/servers` - List all servers with stats
- `GET /api/v1/admin/stats` - Platform statistics
- `GET /api/v1/admin/activity` - Global activity log

### Frontend Components

**Admin Button in ServerList** - Primary entry point to admin dashboard

- Visible only when `user?.isGlobalAdmin === true`
- Shield icon with teal accent color (design system compliant)
- Positioned between "Create Server" and "Settings" buttons in sidebar
- Navigates to `/admin` route on click
- Auto-appears/disappears when admin status changes (within 12min token refresh)

**AdminLayout** - Main layout with sidebar navigation

- Sidebar with 5 main sections: Dashboard, Users, Servers, Activity, Admins
- Header with breadcrumbs and current time
- Protected by `requireGlobalAdmin` prop on ProtectedRoute

**AdminDashboard** - Platform statistics and quick actions

- 6 stat cards: Total users, active users, servers, admins, verified %, weekly active
- Weekly activity breakdown table
- Quick action buttons

**AdminUsers** - User management interface

- Search by email/username
- Filter by: verified, suspended, admin status
- User table with actions: Suspend/Unsuspend, Force Reset, Grant/Revoke Admin
- Pagination

**AdminServers** - Server overview

- Grid view of all servers with member/channel counts
- Creation date, owner info

**AdminActivity** - Activity log timeline

- Timeline of all admin actions
- Action icons and descriptions
- Expandable details showing metadata
- Pagination

**AdminAdmins** - Manage global admins

- List of all global admin users
- Instructions to promote new admins

### Styling

CSS using design system tokens exclusively:

- Dark theme with teal (`var(--color-interactive-default)`) accent color
- Command center aesthetic with layered cards and shadows
- Responsive grid layouts
- State badges (success, error, info, primary, warning)
- Modal dialogs with animation
- Timeline components with icons
- Tables with hover effects

## Security Features

✅ **Privilege Escalation Prevention**

- All admin routes protected by globalAdminMiddleware
- Checks JWT flag AND revocation list
- Fallback DB verification

✅ **Session Invalidation**

- Revoking admin: deletes all user sessions + revocation list
- Suspending user: deletes all sessions
- Force password reset: deletes sessions + sets flag

✅ **Last Admin Protection**

- Cannot revoke if only admin remaining
- Enforced in service layer

✅ **Comprehensive Audit Logging**

- Every admin action logged with:
  - Actor ID (who did it)
  - Action type (what they did)
  - Target and changes (what was affected)
  - IP address and user agent (where from)
  - Timestamp (when)

✅ **Rate Limiting**

- User list: 20 req/min
- User actions: 10 req/min
- Grant/revoke admin: 5 req/5min (strictest)
- Stats: 30 req/min

✅ **GDPR Compliance**

- IP addresses stored securely
- Login history: 90-day retention
- Activity logs: 1-year retention
- Data minimization principle applied

## State Management

**useAdminStore** (Zustand):

- Manages all admin UI state
- Fetch functions for: stats, users, servers, activity logs
- Actions for: suspend, unsuspend, create user, grant/revoke admin
- Pagination state
- Search and filter state
- Error and loading states

## User Flows

### Becoming an Admin

1. Existing admin uses "Make Admin" button on user
2. Backend checks admin status, prevents self-promotion
3. `POST /api/v1/admin/users/:id/grant-admin` called
4. Service grants admin, logs action, deletes any revocation flags
5. New admin's next login includes `isGlobalAdmin: true` in JWT
6. Admin button appears in sidebar, admin can access `/admin` dashboard

**Token Refresh Behavior** (2026-01-17 fix):

- Admin status is cached in JWT tokens (15min expiry)
- When promoted to admin while logged in: Admin button appears within ~12min (next proactive token refresh)
- When demoted from admin while logged in: Admin button disappears within ~12min
- Token refresh endpoint checks current admin status and includes flag in new JWT
- Frontend fetches updated user data (`/api/v1/users/@me`) after each token refresh

### Suspending a User

1. Admin enters user management
2. Clicks "Suspend" on user row
3. Prompted for reason
4. `PATCH /api/v1/admin/users/:id/suspend` called
5. Service:
   - Creates suspension record with reason
   - Deletes user's all Redis sessions
   - Sets `suspended_at` flag in users table
   - Logs action
6. If user tries to login: receives ACCOUNT_SUSPENDED error
7. If user has active sessions: invalidated immediately

### Creating Admin User

1. Admin clicks "Create User" button
2. Form: email, username, password, (optional) grant admin
3. `POST /api/v1/admin/users` called
4. Service:
   - Checks email/username uniqueness
   - Hashes password (Argon2id)
   - Creates user with `emailVerified: true`
   - Optionally promotes to admin
   - Sets `emailVerifiedManually: true`
   - Logs action
5. New user can login immediately (no verification email)

## Acceptance Criteria

### Backend

- [x] Migration creates 4 new tables and modifies users table
- [x] Global admins can be granted/revoked with audit trail
- [x] Global admins automatically have ADMINISTRATOR in all servers
- [x] Suspending user invalidates sessions and prevents login
- [x] Force password reset invalidates sessions and requires reset
- [x] Create user with skip verification works
- [x] Login attempts tracked with IP/user agent
- [x] All admin actions logged
- [x] Last admin protection prevents system lockout
- [x] JWT tokens include isGlobalAdmin flag with revocation list

### API

- [x] 15+ endpoints implemented and protected
- [x] Non-admins receive 403 FORBIDDEN
- [x] Rate limiting applied
- [x] Proper Result types with error codes
- [x] Search users with filters
- [x] Platform stats endpoint
- [x] Activity logs pagination

### Frontend

- [x] /admin route only accessible to global admins
- [x] Admin dashboard displays stats
- [x] User management with search/filter/sort
- [x] Suspend/unsuspend users
- [x] Force password reset
- [x] Create users with verification skipped
- [x] Grant/revoke admin
- [x] Server overview
- [x] Activity log timeline
- [x] Design system compliant (teal accents, proper fonts)

## Implementation Notes

### Key Files Created

**Backend**:

- Migration: `0008_add_global_admin_system.sql`
- Service: `apps/gateway/src/services/admin-service.ts`
- Middleware: `apps/gateway/src/middleware/global-admin-middleware.ts`
- Routes: `apps/gateway/src/routes/admin-routes.ts`
- Types: `packages/types/src/admin/index.ts`

**Frontend**:

- Store: `apps/web/src/stores/admin.ts`
- Layout: `apps/web/src/components/Admin/AdminLayout.tsx`
- Styles: `apps/web/src/components/Admin/Admin.css`
- Pages: `apps/web/src/pages/Admin/*.tsx` (Dashboard, Users, Servers, Activity, Admins)

### Key Modifications

**Backend**:

- `apps/gateway/src/lib/permissions.ts` - Added global admin check
- `apps/gateway/src/services/auth-service.ts` - Added login tracking, suspension checks, token refresh admin flag (2026-01-17)
- `apps/gateway/src/routes/user-routes.ts` - Added GET /@me endpoint to support token refresh fetching latest admin status (2026-01-18)
- `apps/gateway/src/lib/jwt.ts` - Added isGlobalAdmin flag to tokens
- `apps/gateway/src/index.ts` - Registered admin routes
- `packages/db/src/schema.ts` - Added admin system tables

**Frontend**:

- `apps/web/src/components/ProtectedRoute/ProtectedRoute.tsx` - Added requireGlobalAdmin prop
- `apps/web/src/App.tsx` - Added 5 admin routes
- `apps/web/src/components/ServerList/ServerList.tsx` - Added admin button with shield icon (2026-01-17)
- `apps/web/src/components/ServerList/ServerList.module.css` - Added admin button styles (2026-01-17)
- `apps/web/src/stores/auth.ts` - Fetch user data on token refresh (2026-01-17)
- `apps/web/src/hooks/useKeyboardShortcuts.ts` - Fixed infinite loop bug (2026-01-17)
- `apps/web/src/pages/Admin/Dashboard.tsx` - Memoized shortcuts to prevent crashes (2026-01-17)

### Quality Improvements (2026-01-16)

Post-implementation code review identified and fixed several issues to ensure production readiness:

**Performance Optimizations**:

- Fixed N+1 query problem in user list endpoint (reduced from 40+ queries to 3 queries per page)
  - Now uses batch queries with `GROUP BY` for login counts and server counts
  - Changed from individual `Promise.all()` queries to aggregated queries with `inArray()` + `groupBy()`
- Login count now correctly queries `userLoginHistory` table instead of `users` table

**Security Enhancements**:

- Added self-promotion prevention in `grantGlobalAdmin()` function
  - Prevents admin from granting privileges to themselves
  - Returns `PERMISSION_DENIED` error with clear message
- Improved IP extraction in middleware to handle proxy chains
  - Now correctly extracts first IP from `X-Forwarded-For` header when multiple proxies present
  - Handles both Cloudflare (`CF-Connecting-IP`) and standard reverse proxy headers

**Accessibility Improvements**:

- Replaced browser `prompt()` and `alert()` with accessible modal dialogs
  - Full ARIA support: `role="dialog"`, `aria-modal`, `aria-labelledby`, `aria-describedby`
  - Keyboard navigation: Escape to close, Tab for focus management, autoFocus on primary actions
  - Proper focus management with refs for modal and form inputs
  - Success/error feedback with dedicated result modals
- Added comprehensive ARIA labels to all admin interface elements
  - Buttons have descriptive `aria-label` attributes
  - Tables use proper semantic roles (`role="table"`, `role="row"`, `role="cell"`)
  - Search and filter sections have `role="search"` and `aria-label`
  - Loading states use `role="status"` and `aria-live="polite"`

**Bug Fixes**:

- Implemented missing admin filter functionality in user list endpoint
  - Filter now correctly joins with `globalAdmins` table to show/hide admins
- Added body validation to force password reset endpoint
  - Now validates `reason` field with Zod schema (min 1 char, max 500 chars)
- Fixed suspended filter to use `not(isNull(...))` instead of `isNull(...) === false`
- Improved type safety by replacing `any[]` with `SQL[]` for Drizzle ORM conditions

**Design System Compliance**:

- Replaced 8 hardcoded color values with design system CSS variables
  - Badge colors: `#10b981` → `var(--color-success-500)`, etc.
  - Error states: `#ef4444` → `var(--color-error-500)`
  - Used RGB variables for transparency: `rgba(var(--color-success-500-rgb), 0.2)`
- Added new modal styles for accessible dialogs: `.modalDescription`, `.modalActions`, `.formTextarea`

### Critical Bug Fixes (2026-01-17 - Evening)

Post-deployment testing revealed multiple runtime errors preventing admin dashboard usage:

**Dashboard Stats Error**:

- Missing fields in `getPlatformStats()`: `totalServers`, `totalChannels`, `totalMessages`, `newServersToday`
- Caused `Cannot read properties of undefined (reading 'toLocaleString')` in Dashboard.tsx
- Fixed by adding queries for server/channel/message counts

**Activity & Users Infinite Loop**:

- Keyboard shortcuts array defined inline without memoization
- Caused `Maximum update depth exceeded` error
- Fixed by wrapping shortcuts in `useMemo()` (documented in LEARNINGS.md L010)
- Applied to Activity.tsx and Users.tsx

**Admin Feedback 403 Errors** (F031 integration):

- Redundant `authMiddleware` on admin feedback routes (already has `globalAdminMiddleware`)
- Routes mounted in wrong order (general `/admin` before specific `/admin/feedback`)
- SQL template syntax errors in feedback-service.ts (4 occurrences)
- Fixed by removing redundant middleware, reordering routes, and using Drizzle operators (`gte()`, `inArray()`)

**Users Page Type Mismatch**:

- API returned flat structure but TypeScript interface expected nested structure
- Caused `Cannot read properties of undefined (reading 'id')` in Users.tsx:455
- Fixed by restructuring response to match `UserWithActivity` interface
- Added batch queries for `isGlobalAdmin` and `lastLoginAt` to avoid N+1 queries
- Documented in LEARNINGS.md L011

**Files Modified**:

- `apps/gateway/src/services/admin-service.ts` - Added missing stats
- `apps/web/src/pages/Admin/Activity.tsx` - Memoized shortcuts
- `apps/web/src/pages/Admin/Users.tsx` - Memoized shortcuts
- `apps/gateway/src/routes/feedback-routes.ts` - Removed redundant middleware
- `apps/gateway/src/index.ts` - Reordered routes
- `apps/gateway/src/services/feedback-service.ts` - Fixed SQL templates
- `apps/gateway/src/routes/admin-routes.ts` - Fixed response structure
- `docs/architecture/COMPONENTS.md` - Updated API docs
- `LEARNINGS.md` - Added L010, L011

### Bug Fixes & Test Coverage (2026-01-17 - Afternoon)

Post-deployment discovered and resolved critical accessibility and stability issues:

**Accessibility Fixes**:

- Added visible "Admin" button in ServerList sidebar with shield icon and teal accent
  - Only visible to global admins (`user?.isGlobalAdmin === true`)
  - Positioned between "Create Server" and "Settings" buttons
  - Navigates to `/admin` route on click
- Fixed dashboard previously requiring manual URL entry

**Token Refresh Improvements**:

- Backend `refreshTokens()` now includes `isGlobalAdmin` flag in new JWT tokens
- Frontend auth store fetches updated user data (`/api/v1/users/@me`) after token refresh
- Admin promotions/demotions now detected within ~12 minutes (next token refresh cycle)
- Prevents loss of admin status during 15-minute token rotation

**Stability Fixes**:

- Fixed infinite loop in `useKeyboardShortcuts` hook causing AdminDashboard to crash
  - Changed from destructuring store functions to using `getState()` pattern
  - Removed store functions from dependency array to prevent re-render loops
- Memoized keyboard shortcuts array in AdminDashboard component

**Test Coverage** (20 new tests added):

- `apps/gateway/src/services/auth-service.test.ts` - Token refresh with admin flag (5 tests)
  - Validates admin flag inclusion/exclusion based on status
  - Verifies revoked admins don't receive flag
  - Tests token rotation and session storage
- `apps/web/src/stores/auth.test.ts` - User data refresh on token refresh (7 tests)
  - Validates user data fetched after token refresh
  - Tests admin promotion/demotion detection
  - Verifies graceful degradation if user fetch fails
- `apps/web/src/hooks/useKeyboardShortcuts.test.ts` - Regression tests for infinite loop (8 tests)
  - Validates `getState()` pattern prevents re-renders
  - Tests rapid register/unregister cycles (100 iterations)
  - Verifies store update counts

## Testing Strategy

**Unit Tests**:

- `admin-service.test.ts` - All service functions
- `global-admin-middleware.test.ts` - Middleware auth
- `permissions.test.ts` - Global admin permission inheritance

**Integration Tests**:

- Suspend → sessions invalidated → login blocked ✓
- Grant admin → can access admin routes ✓
- Revoke admin → access lost ✓
- Force reset → sessions cleared, flag set ✓
- Create user → emailVerified=true ✓

**Security Tests**:

- Non-admin → 403 FORBIDDEN ✓
- Rate limiting → 429 on excess ✓
- Revoked token → 403 FORBIDDEN ✓
- Last admin → LAST_ADMIN_CANNOT_BE_REVOKED ✓

## Future Enhancements (Out of Scope)

- Granular admin permissions (Super Admin vs. Regular Admin)
- IP whitelisting for admin access
- Two-factor authentication for admins
- Bulk operations (suspend multiple users)
- Advanced analytics (cohort analysis, funnels)
- Email template customization
- Plugin management UI
- Real-time dashboard with WebSocket updates
- Data export for GDPR compliance
- Email preference center for admins

## Related Features

- **F001**: User Authentication - Login tracking integration
- **F005**: Roles & Permissions - Permission inheritance
- **F017**: Audit Logs - Server-level audit (complementary to global logs)
- **F019**: User Settings - Admin can reset user settings

## Deployment Notes

1. Run migration: `pnpm db:migrate`
2. Bootstrap first admin:

   **Option A: Auto-bootstrap via environment variables (recommended for IaC/production):**

   Set all three env vars on the admin-gateway:

   ```bash
   ADMIN_BOOTSTRAP_EMAIL=admin@example.com
   ADMIN_BOOTSTRAP_USERNAME=admin
   ADMIN_BOOTSTRAP_PASSWORD=<strong-password>
   ```

   The first admin is created automatically at startup when no admins exist. Idempotent — safe to leave configured across restarts.

   **Option B: Using script (local development):**

   ```bash
   pnpm tsx scripts/create-admin.ts
   ```

   Creates user "admin" with password "admin" (customize via `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` env vars).

   **Option C: Manual SQL (emergency):**

   ```sql
   -- First, create a user account through normal registration
   -- Then grant admin privileges:
   INSERT INTO global_admins (user_id, granted_by, reason)
   VALUES ('your-user-uuid', 'your-user-uuid', 'Initial bootstrap');
   ```

3. First admin logs in and receives `isGlobalAdmin: true` in JWT
4. Access `/admin` dashboard (hidden route)

### Programmatic / IaC Access

For Infrastructure-as-Code tooling (Terraform, Pulumi, scripts), set `ADMIN_API_KEY` on the admin-gateway:

```bash
ADMIN_API_KEY=<at-least-32-character-secret>
```

Authenticate requests with `Authorization: Bearer adminkey_<key>`:

```bash
curl -H "Authorization: Bearer adminkey_${ADMIN_API_KEY}" \
     https://admin.internal/api/v1/admin/users
```

API key auth bypasses the JWT login flow and CSRF protection, making it suitable for headless automation. The admin-gateway is VPN-only, so the API key provides defense-in-depth rather than sole protection.

See [scripts/README.md](../../scripts/README.md) for script documentation.

## Performance Considerations

- Global admin check cached in JWT (no DB query on auth)
- Redis revocation list for immediate effect (15min TTL)
- Activity logs indexed by (actor_id, created_at) and (target_type, target_id, created_at)
- Login history indexed by (user_id, created_at)
- Rate limiting prevents abuse
- Pagination on all data-heavy endpoints (users, servers, activity)

## Compliance

- **GDPR**: IP address storage, data retention policies, right to erasure
- **Security**: OAuth-ready, 2FA-ready, IP whitelisting ready
- **Audit**: Complete action logging with immutable records
- **Privacy**: Activity logs only for security/moderation purposes
