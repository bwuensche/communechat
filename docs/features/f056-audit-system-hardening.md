# Feature: Audit System Hardening

**ID**: F056 | **Status**: 📋 Ready | **Priority**: P1 | **Size**: M

## What

Comprehensive hardening of the audit system (F017 server audit + F020 global admin audit) based on a full security review. Fixes a critical schema bug, wires missing cleanup jobs, adds input validation, improves the admin Activity page with filtering/export/date-range capabilities, and updates documentation to reflect actual implementation coverage.

## Why

- **Critical bug**: `actor_id NOT NULL` + `ON DELETE SET NULL` will crash when deleting any user with audit history
- **Unbounded growth**: Cleanup job exists but is never scheduled — audit_logs table grows indefinitely
- **Missing validation**: Path params not UUID-validated, filter params not enum-validated — causes 500s instead of 400s
- **Admin UX gaps**: No action type filtering, no export, no date range picker, missing action type mappings cause wrong icons
- **Documentation drift**: Feature doc claims 27 integrated action types; only roles/members are actually wired

## Acceptance Criteria

- [x] Deleting a user with audit history succeeds (actor_id becomes NULL)
- [x] Audit log cleanup job runs daily and on startup (90-day retention)
- [x] `cleanupOldAuditLogs(0)` is rejected (minimum 1 day)
- [x] Non-UUID path params on admin audit routes return 400, not 500
- [x] Invalid actionType/targetType values return 400 with descriptive error
- [x] Activity page shows correct icons for USER_EMAIL_VERIFIED_MANUALLY and SERVER_DELETED
- [x] Rapid pagination doesn't cause stale data (AbortController cancels in-flight requests)
- [x] Activity page error messages can be dismissed
- [x] Action type filter dropdown filters the activity log
- [x] Date range picker constrains activity log time window
- [x] Export button downloads audit data as CSV or JSON
- [x] Timestamps show timezone indicator
- [x] F017 doc notes which action types are actually integrated vs defined-only
- [x] GDPR note added about email storage in global_activity_logs

## Technical Approach

### Components Affected

| Component          | Change | Details                                              |
| ------------------ | ------ | ---------------------------------------------------- |
| packages/db        | Modify | Migration 0041: DROP NOT NULL on actor_id            |
| apps/gateway       | Modify | Wire cleanup job, retention guard, enum validation   |
| apps/admin-gateway | Modify | UUID validation, enum validation on audit routes     |
| apps/admin         | Modify | Activity page: filter, export, date range, bug fixes |
| docs/features      | Modify | F017 doc updates, GDPR note                          |

### Data Changes

Migration 0041: `ALTER TABLE audit_logs ALTER COLUMN actor_id DROP NOT NULL;`

## Dependencies

- **Requires**: F017 (Audit Logs), F020 (Global Admin)
- **Blocks**: None
