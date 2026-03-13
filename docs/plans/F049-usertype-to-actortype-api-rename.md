# Plan: F049 - Rename `userType` → `actorType` in API Responses

**Author**: Agent | **Created**: 2026-03-13 | **Status**: Completed

## Overview

Rename the `userType` field to `actorType` in all API responses, shared types, and frontend consumers. This completes the terminology migration started in F048 (database `user_type` → `actor_type`). The API layer still exposes `userType`, creating an inconsistency between the DB column name (`actor_type`), the Drizzle property (`actorType`), and the API field (`userType`).

## Prerequisites

Before implementing, complete these steps:

- [x] F048 actors schema redesign completed
- [x]Check [LEARNINGS.md](../../LEARNINGS.md) for related issues (L033)
- [x]Verify no in-flight features depend on `userType` field name

## Approach

### Option A: Direct Rename (Recommended)

**Description**: Rename `userType` → `actorType` across types, backend routes, and frontend in a single coordinated change. The scope is small (~15 files) and all consumers are internal (no external API clients).

**Pros**:

- Clean, consistent terminology end-to-end (DB → API → frontend)
- Small scope — only 15 files need changes
- No backward-compat shim needed (internal API, no external consumers)

**Cons**:

- Requires coordinated backend + frontend change in one commit

**Effort**: S (1-2 hours)

### Option B: Dual-field Transition

**Description**: Return both `userType` and `actorType` in API responses during a transition period, then drop `userType`.

**Why not chosen**: Overkill for an internal API with no external consumers. Adds complexity for no benefit.

## Implementation Steps

### Phase 1: Types (Lead)

1. [ ] Rename `UserType` type alias to `ActorType` in `packages/types/src/agent.ts`
   - **Files**: `packages/types/src/agent.ts`
   - **Details**: `export type ActorType = "human" | "agent"`. Keep `UserType` as deprecated alias. Update `AgentProfile.userType` → `AgentProfile.actorType`.

2. [ ] Rename `userType` → `actorType` in `User` interface
   - **Files**: `packages/types/src/entities/index.ts`
   - **Details**: Line 14: `actorType?: "human" | "agent"`

3. [ ] Rename `userType` → `actorType` in `UserWithActivity` interface
   - **Files**: `packages/types/src/admin/index.ts`
   - **Details**: Line 104: `actorType: "human" | "agent"`

### Phase 2: Backend (backend agent)

4. [ ] Update admin routes response mapping
   - **Files**: `apps/gateway/src/modules/admin/routes.ts`
   - **Details**: Lines 324, 327: change `userType: u.actorType` → `actorType: u.actorType`

5. [ ] Update agent profile-service response mapping
   - **Files**: `apps/gateway/src/modules/agents/profile-service.ts`
   - **Details**: Line 42: change `userType: row.actorType` → `actorType: row.actorType`

6. [ ] Rename `userTypeFilter` parameter in member-service
   - **Files**: `apps/gateway/src/modules/roles/member-service.ts`
   - **Details**: Lines 390, 413-414: rename `userTypeFilter` → `actorTypeFilter`

7. [ ] Rename `userType` query param in roles routes
   - **Files**: `apps/gateway/src/modules/roles/routes.ts`
   - **Details**: Lines 228, 239, 258: rename query param and JSDoc from `userType` to `actorType`

8. [ ] Update backend tests
   - **Files**: `apps/gateway/src/modules/agents/profile-service.test.ts`
   - **Details**: Line 217: `expect(result.value.agent.actorType).toBe("agent")`

### Phase 3: Frontend (frontend agent)

9. [ ] Update admin Users page
   - **Files**: `apps/web/src/pages/Admin/Users.tsx`
   - **Details**: Line 713: change `userWithActivity.userType` → `userWithActivity.actorType`

10. [ ] Update AgentsTab query parameter
    - **Files**: `apps/web/src/components/server/ServerSettings/AgentsTab.tsx`
    - **Details**: Line 94: change `userType: "human"` → `actorType: "human"`

11. [ ] Update frontend tests
    - **Files**: `apps/web/src/stores/agents.test.ts`, `apps/web/src/components/ai/ArtifactBrowser/ArtifactBrowser.test.ts`
    - **Details**: Change mock data from `userType: "agent"` → `actorType: "agent"`

## Test Strategy

| Test Type   | Coverage                        | Location                            |
| ----------- | ------------------------------- | ----------------------------------- |
| Unit        | Agent profile response shape    | `apps/gateway/tests/unit/`          |
| Unit        | Admin list response shape       | `apps/gateway/tests/unit/`          |
| Unit        | Frontend stores + components    | `apps/web/src/**/*.test.ts`         |
| Integration | Admin user list, agent creation | `apps/gateway/src/__integration__/` |

**Key test cases**:

- [x]Agent creation response contains `actorType: "agent"` (not `userType`)
- [x]Admin user list returns `actorType` field
- [x]Member search with `actorType=human` filter works
- [x]Frontend admin page renders agent badge correctly

## Documentation Updates

After implementation, update these docs (run `/docs-touched` to verify):

- [x]`docs/features/f038-agent-apis.md` — Update response examples
- [x]`docs/features/f045-native-agent-integration.md` — Update type references
- [x]`docs/architecture/data-model/bots-agents.md` — Update API field names
- [x]`BACKLOG.md` — Mark F049 complete
- [x]`WHATS_NEW.md` — Add breaking API field rename entry

## Risks & Mitigations

| Risk                             | Impact | Likelihood | Mitigation                                       |
| -------------------------------- | ------ | ---------- | ------------------------------------------------ |
| Frontend/backend deploy mismatch | M      | L          | Single commit, internal API, no separate deploys |
| Missed consumer of `userType`    | L      | L          | TypeScript will catch at compile time            |

## Open Questions

- [x]Should the query parameter on `/members/search` be renamed from `userType` to `actorType`? (Recommendation: yes, for consistency)

## Review Checklist

Before starting implementation, verify:

- [x] Approach aligns with F048 follow-up goals
- [x] All dependencies identified (3 type files, 4 backend files, 3 frontend files)
- [x] Test strategy covers all API surfaces
- [x] Documentation update list is complete
- [x] No conflicts with existing ADRs

## Team Assignments

| Agent    | Phase   | Files                                   |
| -------- | ------- | --------------------------------------- |
| Lead     | Phase 1 | `packages/types/src/**` (3 files)       |
| backend  | Phase 2 | `apps/gateway/src/modules/**` (5 files) |
| frontend | Phase 3 | `apps/web/src/**` (4 files)             |

**Workflow**: Lead updates types first (Phase 1) → backend + frontend work in parallel (Phase 2 + 3) → Lead runs tests + commits.

---

## Execution Log

### Session 1 - 2026-03-13

**Completed**:

- Phase 1: Updated 3 type files (`ActorType` alias, `AgentProfile.actorType`, `User.actorType`, `UserWithActivity.actorType`)
- Phase 2: Backend agent updated 5 files (admin routes, profile-service, member-service, roles routes, validation schema)
- Phase 3: Frontend agent updated 4 files (admin page, agents tab, 2 test files)
- Extra: Backend agent caught `searchMembersQuerySchema` in `packages/utils/src/validation.ts` that also needed `userType` → `actorType`
- All 595 gateway tests pass, 0 remaining `userType` references in gateway or web
