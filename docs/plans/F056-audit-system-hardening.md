# Plan: F056 - Audit System Hardening

**Author**: Lead | **Created**: 2026-04-11 | **Status**: Approved

## Overview

Comprehensive hardening of the audit system based on a security review. Fixes a critical schema bug (actor_id NOT NULL + ON DELETE SET NULL), wires missing cleanup jobs, adds input validation on API routes, improves the admin Activity page with filtering/export/date-range, and updates documentation.

## Prerequisites

- [x] Read feature spec: [docs/features/f056-audit-system-hardening.md](../features/f056-audit-system-hardening.md)
- [x] Read F017 spec: [docs/features/f017-audit-logs.md](../features/f017-audit-logs.md)
- [x] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues
- [x] Verify dependencies complete: F017 ✅, F020 ✅

## Approach

### Option A: Fix-in-place (Recommended)

**Description**: Apply targeted fixes to existing files. No new modules or architectural changes — all findings are addressable with edits to existing code.

**Pros**:

- Minimal blast radius — each fix is isolated
- No new abstractions or files beyond the migration
- Can be implemented and verified incrementally

**Cons**:

- Frontend features (filter/export/date-range) add moderate complexity to Activity page

**Effort**: M

## Implementation Steps

### Phase 1: Schema & Types (Lead)

1. [x] Create migration 0041 to drop NOT NULL on actor_id
   - **Files**: `packages/db/migrations/0041_fix_audit_logs_actor_nullable.sql`
   - **Details**: `ALTER TABLE audit_logs ALTER COLUMN actor_id DROP NOT NULL;`

2. [x] Update Drizzle schema to remove .notNull() on actorId
   - **Files**: `packages/db/src/schema.ts`

3. [x] Update migration journal
   - **Files**: `packages/db/migrations/meta/_journal.json`

4. [x] Update AuditLogEntry type — actorId should be `string | null`
   - **Files**: `packages/types/src/entities/index.ts`

### Phase 2: Backend Hardening (backend agent)

5. [x] Wire cleanup job in gateway index.ts
   - **Files**: `apps/gateway/src/index.ts`
   - **Details**: Import cleanupOldAuditLogs, add setInterval (24h) + startup run, matching existing cleanup pattern

6. [x] Add retention guard (retentionDays >= 1)
   - **Files**: `apps/gateway/src/modules/admin/audit-service.ts`

7. [x] Add UUID validation on admin audit route path params
   - **Files**: `apps/admin-gateway/src/modules/admin/audit-routes.ts`
   - **Details**: zValidator("param", z.object({ serverId: z.string().uuid() })) and same for /:id

8. [x] Switch actionType/targetType to z.enum() validation
   - **Files**: `apps/admin-gateway/src/modules/admin/audit-routes.ts`, `apps/gateway/src/modules/admin/routes.ts`
   - **Details**: Import AuditActionType values, use z.enum([...]) or z.nativeEnum()

9. [x] Add dateFrom/dateTo query params to admin activity route
   - **Files**: `apps/admin-gateway/src/modules/admin/routes.ts`, `apps/admin-gateway/src/modules/admin/service.ts`
   - **Details**: Add z.coerce.date().optional() params, pass to getGlobalActivityLogs, add WHERE filters

### Phase 3: Frontend Fixes (frontend agent)

10. [x] Add missing ACTION_TYPE_MAP entries
    - **Files**: `apps/admin/src/pages/Activity.tsx`
    - **Details**: USER_EMAIL_VERIFIED_MANUALLY → "login", SERVER_DELETED → "server_deleted" (or closest match)

11. [x] Add AbortController to fetchActivityLogs
    - **Files**: `apps/admin/src/stores/admin.ts`
    - **Details**: Store AbortController ref, abort previous on new fetch, pass signal to apiCall

12. [x] Add error dismissal
    - **Files**: `apps/admin/src/pages/Activity.tsx`
    - **Details**: Add close button on error banner, clear activityError on click

### Phase 4: Frontend Features (frontend agent)

13. [x] Add action type filter dropdown
    - **Files**: `apps/admin/src/pages/Activity.tsx`
    - **Details**: Select with AdminActionType values, calls fetchActivityLogs(0, actionType)

14. [x] Add date range picker
    - **Files**: `apps/admin/src/pages/Activity.tsx`, `apps/admin/src/stores/admin.ts`
    - **Details**: Two date inputs (from/to), pass as query params to API. Update store fetchActivityLogs to accept dateFrom/dateTo.

15. [x] Add export functionality
    - **Files**: `apps/admin/src/pages/Activity.tsx`
    - **Details**: Export button with CSV/JSON options. Fetch all matching logs (up to limit), generate file, trigger download via blob URL.

16. [x] Add timezone indicator on timestamps
    - **Files**: `apps/admin/src/pages/Activity.tsx` or `apps/admin/src/components/Admin/ActivityTimeline/ActivityTimeline.tsx`
    - **Details**: Show timezone abbreviation (e.g., "PST", "UTC+2") next to timestamps

### Phase 5: Documentation (Lead)

17. [x] Update F017 feature doc
    - **Files**: `docs/features/f017-audit-logs.md`
    - **Details**: Note which action types are integrated (roles, members) vs defined-only. Fix schema doc (actor_id nullable). Note cleanup job status.

18. [x] Add GDPR note
    - **Files**: `docs/features/f017-audit-logs.md` or `docs/features/f020-global-admin.md`
    - **Details**: Note that email is stored in global_activity_logs metadata for USER_CREATED events — include in data deletion procedures.

19. [x] Update BACKLOG.md and WHATS_NEW.md
    - **Files**: `BACKLOG.md`, `WHATS_NEW.md`

## Test Strategy (TDD)

### Test Categories Applied

- [x] **Functional**: Cleanup guard, date filtering, export generation
- [x] **Integration**: Schema migration validates, API routes return correct status codes
- [x] **Security**: UUID validation returns 400, enum validation returns 400, retention guard prevents mass deletion

### Key Test Cases

**Functional**:

- [x] cleanupOldAuditLogs(0) returns 0 and does not delete
- [x] cleanupOldAuditLogs(90) deletes old entries
- [x] Date range filtering returns correct subset
- [x] Export generates valid CSV/JSON

**Security**:

- [x] Non-UUID serverId returns 400
- [x] Non-UUID entry id returns 400
- [x] Invalid actionType returns 400
- [x] Invalid targetType returns 400

## Documentation Updates

- [x] `docs/features/f017-audit-logs.md` - Note partial integration, fix schema, GDPR note
- [x] `docs/features/f056-audit-system-hardening.md` - Mark complete
- [x] `BACKLOG.md` - Add F056, mark done
- [x] `WHATS_NEW.md` - Add entry

## Risks & Mitigations

| Risk                                          | Impact | Likelihood | Mitigation                                       |
| --------------------------------------------- | ------ | ---------- | ------------------------------------------------ |
| Migration on live DB with large audit_logs    | M      | L          | DROP NOT NULL is instant, no table rewrite       |
| AbortController breaks existing fetch pattern | L      | L          | Only abort on new fetch, graceful error handling |
| Export of large datasets blocks UI            | M      | M          | Cap export at 1000 rows, show progress           |

## Execution Log

### Session 1 - 2026-04-11

**Completed**:

- Full security review and findings documentation
- Feature spec and plan creation
- All implementation phases

---

## Completion

- [x] All steps checked off
- [x] All tests passing (`pnpm test`)
- [x] Lint passing (`pnpm lint`)
- [x] Documentation updated
- [x] WHATS_NEW.md entry added
- [x] Plan status changed to "Completed"
- [x] BACKLOG.md updated
