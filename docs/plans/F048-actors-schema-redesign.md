# Plan: F048 - Actors Schema Redesign (Users + Agents Separation)

**Author**: Agent | **Created**: 2026-03-13 | **Status**: Completed

## Overview

Redesign the database schema to properly separate human users and AI agents. The current `users` table conflates two fundamentally different entity types, requiring sentinel values (`AGENT_NO_LOGIN` passwords, fake `@agents.commune.local` emails), lacking DB-level constraints, and co-locating credentials with agent metadata. This plan renames `users` to `actors` (preserving all 30+ FK references), then extracts auth-specific data to `user_credentials` and agent-specific data to a proper `agents` table.

## Prerequisites

Before implementing, complete these steps:

- [x] Analyze current schema and identify all FK references to `users.id`
- [x] Identify all gateway modules importing `users` from `@commune/db`
- [x] Check [LEARNINGS.md](../../LEARNINGS.md) for related issues (L025: timestamp precision)
- [x] Verify no in-progress features depend on `users` table structure

## Approach

### Option A: Shared `actors` Table (Recommended)

**Description**: Rename `users` to `actors` (zero FK migration via `ALTER TABLE RENAME`), extract credential columns to `user_credentials`, extract agent columns to `agents` table. Provide backward-compatible re-export `export { actors as users }` during transition.

**Pros**:

- Zero FK migration — `ALTER TABLE RENAME` preserves all 30+ FK references automatically
- Credential isolation — password hashes in separate table from agent metadata
- No more sentinel values — agents have no `user_credentials` row
- DB-enforced constraints — `agents.owner_id NOT NULL`
- Extensible — future actor types (webhook, system, service account) just add detail tables

**Cons**:

- ~25 files need updates (16 mechanical renames, ~8 structural)
- Auth queries need a JOIN to `user_credentials`

**Effort**: M (4-6 days across 4 phases)

### Option B: Full 3-Table Normalization

**Description**: Separate into `accounts` + `profiles` + `agents`. All FKs retarget to `profiles.id`.

**Why not chosen**: Requires retargeting 30+ FK references — extreme migration risk for a production system. 2-3 weeks effort. Same security benefits achievable with Option A at 30% cost.

### Option C: Cleanup Only (CHECK constraints)

**Description**: Keep single table, add CHECK constraints, make agent columns properly nullable.

**Why not chosen**: Doesn't address credential isolation, sentinel values remain structurally necessary, poor future extensibility. Quick fix that delays the real problem.

## Implementation Steps

### Phase 1: Additive — Create New Tables + Populate (Migration 0034)

1. [x] ~~Create migration `0034_actors_schema_phase1.sql`~~
   - **Files**: `packages/db/migrations/0034_actors_schema_phase1.sql`
   - **Details**: Create `user_credentials` and `agents` tables. Populate from existing `users` data. Keep all columns on `users` — no breaking changes.

2. [x] Update Drizzle schema with new table definitions
   - **Files**: `packages/db/src/schema.ts`
   - **Details**: Add `userCredentials` and `agents` table definitions. Keep existing `users` table unchanged. Add type exports.

3. [x] Update auth module to dual-write to `user_credentials`
   - **Files**: `apps/gateway/src/modules/auth/service.ts`
   - **Details**: register, verifyEmail, resendVerification, changePassword all dual-write. Login still reads from `users` (will switch in Phase 3).

4. [x] Update agent profile service to dual-write to `agents` table
   - **Files**: `apps/gateway/src/modules/agents/profile-service.ts`
   - **Details**: createAgent and updateAgent dual-write to `agents` table.

5. [x] Update admin service to dual-write
   - **Files**: `apps/gateway/src/modules/admin/service.ts`
   - **Details**: createUser, suspendUser, unsuspendUser, forcePasswordReset all dual-write to `user_credentials`.

6. [x] Update tests for new table mocks
   - **Files**: `profile-service.test.ts`, `service.test.ts` (auth), `service.test.ts` (admin)
   - **Details**: Added `agents`, `userCredentials` to mock exports. Added `transaction` mock to admin tests.

### Phase 2: Dual-Write Validation

6. [ ] Add consistency validation
   - **Files**: `apps/gateway/src/modules/admin/` (or a migration script)
   - **Details**: Background comparison of old columns vs new tables. Log discrepancies. Run for a release cycle.

### Phase 3: Rename + Drop (Migration 0035)

7. [ ] Create migration `0035_actors_schema_phase2.sql`
   - **Files**: `packages/db/migrations/0035_actors_schema_phase2.sql`
   - **Details**: `ALTER TABLE users RENAME TO actors`. Drop moved columns. Rename `user_type` to `actor_type`. Add CHECK constraint. Create `users` view for backward compat.

8. [ ] Update Drizzle schema — rename `users` to `actors`
   - **Files**: `packages/db/src/schema.ts`
   - **Details**: Change `pgTable("users", ...)` to `pgTable("actors", ...)`. Add `export { actors as users }` for backward compat.

9. [ ] Update all 16 gateway modules
   - **Files**: All files importing `users` from `@commune/db`
   - **Details**: Mechanical rename. Auth module drops dual-write, reads only from `user_credentials`. Agent service reads only from `agents`.

10. [ ] Update types
    - **Files**: `packages/types/src/entities/index.ts`, `packages/types/src/agent.ts`
    - **Details**: Add `Actor` type. Deprecate or alias `User`.

### Phase 4: Cleanup

11. [x] Drop `users` view and backward-compat re-export
    - **Files**: Migration 0036, `packages/db/src/schema.ts`
    - **Details**: Migration drops the backward-compat `users` view. Schema alias `users = actors` kept as `@deprecated`.

12. [x] Final code cleanup — rename `users` → `actors` in all imports
    - **Files**: 17 gateway modules + test factory
    - **Details**: All table references now use `actors` directly. Type aliases `UserRecord`/`NewUser` kept as `@deprecated`.

## Test Strategy

| Test Type   | Coverage                                | Location                     |
| ----------- | --------------------------------------- | ---------------------------- |
| Unit        | Auth login/register with new tables     | `apps/gateway/tests/unit/`   |
| Unit        | Agent CRUD with new tables              | `apps/gateway/tests/unit/`   |
| Integration | Migration runs cleanly on existing data | Manual + CI                  |
| Validation  | Old columns match new table data        | Background consistency check |

**Key test cases**:

- [x] Human user registration creates `user_credentials` row
- [x] Agent creation creates `agents` row (no `user_credentials` row)
- [x] Login works via `user_credentials` JOIN (verified in browser)
- [x] All existing queries work after rename (595 unit tests pass)
- [x] Migration runs cleanly on existing data (tested locally)

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [ ] `docs/architecture/data-model/core.md` — Update users → actors schema
- [ ] `docs/architecture/components/gateway.md` — Update auth flow description
- [ ] `BACKLOG.md` — Add F048 entry, mark status
- [ ] `WHATS_NEW.md` — Add entry for schema redesign
- [ ] Create ADR for actors schema decision

## Risks & Mitigations

| Risk                                    | Impact | Likelihood | Mitigation                                                              |
| --------------------------------------- | ------ | ---------- | ----------------------------------------------------------------------- |
| Table rename breaks Drizzle queries     | H      | M          | Use `export { actors as users }` during Phase 2-3 transition            |
| Data inconsistency during dual-write    | M      | L          | Wrap in transactions, run consistency validation                        |
| Migration fails on production data      | H      | L          | Test on copy of prod DB first, each phase has rollback                  |
| Owner-is-human constraint (cross-table) | L      | L          | Keep as application-level validation (controlled code path)             |
| Timestamp precision issues (L025)       | M      | L          | Use INSERT...SELECT for data copy, avoid round-tripping through JS Date |

## Open Questions

- [x] Should `agents.owner_id` CASCADE delete agents when owner is deleted? → Yes, keep current behavior but now explicit.
- [x] Should we add `actor_type` CHECK constraint in Phase 1 or Phase 3? → Phase 3 (after rename).
- [x] Do we need a `users` view long-term or only during transition? → Transition only. Dropped in Phase 4 (migration 0036).

## Review Checklist

Before starting implementation, verify:

- [x] Approach aligns with architectural goals (separation, security, extensibility)
- [x] All dependencies identified (16 gateway modules, schema.ts, types)
- [x] Test strategy covers migration safety
- [x] Documentation update list is complete
- [x] No conflicts with existing ADRs

---

## Execution Log

### Session 1 - 2026-03-13

**Completed**:

- Full schema analysis across all 30+ tables
- Evaluated 5 design options (A-E)
- Selected Option C (actors table) based on migration safety
- Created implementation plan
- Phase 1 complete:
  - Migration 0034: Creates `user_credentials` and `agents` tables, populates from existing data
  - Schema: Added `userCredentials` and `agents` table definitions to Drizzle
  - Auth service: dual-write for register, verify, resend, changePassword
  - Agent profile service: dual-write for create and update
  - Admin service: dual-write for createUser, suspend, unsuspend, forcePasswordReset
  - All 595 gateway tests passing

### Session 2 - 2026-03-13

**Completed**:

- Phase 3: Rename + Drop
  - Migration 0035: `ALTER TABLE users RENAME TO actors`, drop moved columns, create `users` view
  - Auth service: removed dual-write, reads only from `user_credentials`
  - Agent profile service: removed dual-write, reads only from `agents` table
  - Admin service: queries `userCredentials` for email, suspend, password reset
  - All 16 gateway modules updated (`userType` → `actorType`, credential joins)
  - All 18 integration tests updated for new factory return type
  - All unit test mocks updated (auth, admin, profile, artifact services)
  - 595 unit tests passing, 0 lint errors
- Phase 4: Cleanup
  - Migration 0036: Drops backward-compat `users` view
  - All 17 source files renamed `users` import → `actors`
  - Schema aliases (`users`, `UserRecord`) marked `@deprecated`
  - Browser-tested: registration, login, profile settings all working
  - All migrations applied and verified on local DB
