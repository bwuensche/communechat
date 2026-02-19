# Plan: F047 - Scoped Permission Bitmaps and Route Security Contracts

**Author**: Codex | **Created**: 2026-02-18 | **Status**: Completed

## Overview

This plan introduces a fast, scoped permission system using precomputed bitmaps at three levels: global, server, and channel. It keeps the current role model as the source of truth during rollout, then progressively switches read paths to bitmap lookups and adds route-level security contracts that can be linted in CI.

## Goals

- Reduce endpoint permission check cost to O(1) bitmap lookup in the common path.
- Support explicit permission scopes: global, server, channel.
- Keep permission model easy to extend (new bit definitions, scope mapping, UI configurability).
- Make route security auditable with a route-policy manifest and linter.
- Ship with no auth regression during migration.

## Non-Goals

- Immediate removal of `roles`, `member_roles`, or `channel_permission_overrides`.
- One-shot refactor of every gateway/chat route in a single PR.

## Prerequisites

- [x] Read feature spec: [docs/features/f005-roles-permissions.md](../features/f005-roles-permissions.md)
- [x] Read architecture: [docs/architecture/data-model/permissions.md](../architecture/data-model/permissions.md)
- [x] Verify migration constraints in `packages/db/migrations/meta/_journal.json`

## Approach

### Option A: Projection Tables + Gradual Cutover (Recommended)

Keep current role tables as write-source. Maintain projection tables containing resolved bitmaps per scope:

- `user_global_permissions`
- `member_server_permissions`
- `member_channel_permissions`

Permission checks are projection-authoritative. Missing required projection rows fail closed.

Pros:

- Fast lookups without blocking migration.
- Safer rollout with staged cutover and fail-closed behavior.
- Backfill + incremental updates are straightforward.

Cons:

- Temporary dual-write complexity while role tables remain write-source.

### Option B: Hard Cutover to New Tables

Move all writes and reads to new tables immediately.

Why not chosen:

- High outage risk; hard to validate across all routes/services in one deployment.

## Permission Resolution Model

1. Global check: read `user_global_permissions.permissions`.
2. Server check: read `member_server_permissions.permissions` (already includes default role + assigned roles + global overlays where defined).
3. Channel check:
   - read `member_channel_permissions.permissions` for `(user_id, channel_id)`;
   - if missing and channel has no overrides, use server bitmap from `member_server_permissions`;
   - if channel has overrides and projection row is missing, deny (fail closed).
4. Evaluate with bitwise predicate:
   - single: `(perms & required) = required`
   - any-of: `(perms & mask) <> 0`
5. `ADMINISTRATOR` remains super-bit bypass.

## Implementation Steps

### Phase 1: Foundation (current slice)

1. [x] Add projection tables + indexes + backfill migration.
   - **Files**: `packages/db/migrations/0032_add_permission_bitmaps.sql`, `packages/db/src/schema.ts`
2. [x] Update architecture and feature docs for the new model.
   - **Files**: `docs/architecture/data-model/permissions.md`, `docs/features/f005-roles-permissions.md`, `docs/architecture/DATA_MODEL.md`

### Phase 2: Projection Writers

3. [x] Add projection recompute paths in role/member/channel override write operations.
   - **Files**: `apps/gateway/src/services/role-service.ts`, `apps/gateway/src/services/member-service.ts`, `apps/gateway/src/services/channel-override-service.ts`
4. [x] Add idempotent recompute helpers and tests.
   - **Files**: `apps/gateway/src/lib/permissions-projection.ts`, `apps/gateway/src/lib/permissions-projection.test.ts`

### Phase 3: Read Path Cutover

5. [x] Switch gateway and chat permission reads to projection-first logic.
   - **Files**: `apps/gateway/src/lib/permissions.ts`, `services/chat/src/lib/permissions.ts`
6. [x] Use temporary fallback behind a feature flag during the initial cutover window.
   - **Files**: same as above

### Phase 4: Route Security Contracts + Linter

7. [x] Introduce route-policy manifest with explicit auth/permission requirements.
   - **Files**: `apps/gateway/src/routes/route-security.ts`
8. [x] Add CI linter that fails on undocumented/unsecured non-public routes.
   - **Files**: `scripts/validate-route-security.ts`, root `package.json`

### Phase 5: Permission Catalog + UI Configurability

9. [x] Create canonical permission catalog (bit, scope, configurable, default visibility).
   - **Files**: `packages/permissions/src/catalog.ts`
10. [x] Expose catalog via API and render dynamically in role/permission UI.

- **Files**: gateway route + `apps/web/src/stores/roles.ts` + role editor components

### Phase 6: Cleanup

11. [x] Remove legacy fallback and dead code once coverage passes.
12. [x] Reassess whether projection tables become source-of-truth or remain derived caches.
    - **Decision (2026-02-19)**: keep projection tables as derived caches in v1; keep `roles`/`member_roles`/`channel_permission_overrides` as write-source-of-truth.
13. [x] Add projection freshness monitoring and alert logging in gateway runtime.
    - **Files**: `apps/gateway/src/jobs/permission-projection-monitor.ts`, `apps/gateway/src/index.ts`

## Route-Linter Design

Route policy contract (target shape):

```ts
type RouteVisibility = "public" | "authenticated";

type RoutePolicy = {
  id: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  visibility: RouteVisibility;
  requiredScopes?: ("global" | "server" | "channel")[];
  requiredPermissions?: string[];
  rationale?: string; // required for public routes
};
```

Linter checks:

1. Every registered route has one policy entry.
2. Non-public routes require `authMiddleware`.
3. Non-public mutating routes require either permission contract or explicit rationale.
4. Public routes require explicit rationale.

## Parallel Execution Plan (Sub-Agent Friendly)

- Lane A (DB + Projection Engine): schema, migration, projection recompute services.
- Lane B (Gateway Read Path): gateway permission lib + route integration.
- Lane C (Chat Read Path): chat permission lib + internal route integration.
- Lane D (Security Contracts): route-policy manifest + linter + CI.
- Lane E (Web Configurability): permission catalog API + dynamic UI controls.

Coordination rule: each lane owns a distinct file set; shared files (`docs/features/f005-roles-permissions.md`, `docs/architecture/data-model/permissions.md`) are updated by a single lane at merge time.

## Validation Strategy

- Unit tests for bitmap checks and projection recompute helpers.
- Integration tests for server/channel/global authz decisions.
- Route-linter CI check for policy coverage.
- Required repo checks:
  - `pnpm lint`
  - `pnpm test`
  - `pnpm typecheck`
  - `pnpm --filter @commune/db validate-migrations`

## Risks and Mitigations

| Risk                                | Impact | Likelihood | Mitigation                                                                |
| ----------------------------------- | ------ | ---------- | ------------------------------------------------------------------------- |
| Projection stale after role updates | High   | Medium     | Transactional recompute hooks + fail-closed checks on missing projections |
| Channel projection table growth     | Medium | Medium     | Store sparse channel rows (only channels with overrides)                  |
| Route policy drift                  | High   | Medium     | Linter in CI + policy as code                                             |
| Permission bit collisions           | High   | Low        | Central catalog with reserved bit allocation                              |

## Open Questions

- Should global-level permissions be user-based only, or also token/principal-based in v1?
- Should channel projections be sparse forever, or materialized fully for hot servers?
- Should `ADMINISTRATOR` remain bypass-all across all scopes, or be split by scope in the future?

## Execution Log

### Session 1 - 2026-02-18

Completed:

- Drafted scoped bitmap rollout plan.
- Implemented phase-1 schema migration and documentation updates.

Next:

- Add projection recompute functions and projection-first read path in gateway/chat.

### Session 2 - 2026-02-18

Completed:

- Added projection recompute helper + tests and wired recompute triggers in role/member/channel-override/server write paths.
- Switched gateway/chat permission reads to projection-first with temporary legacy fallback during initial cutover.
- Added route security manifest (`apps/gateway/src/routes/route-security.ts`) with full coverage for mounted gateway routes.
- Added route security validator (`scripts/validate-route-security.ts`) and wired it into root lint pipeline via `pnpm validate:route-security`.

Next:

- Keep route-security manifest aligned with new endpoints so each policy declares concrete permission bits or explicit ownership/service authorization.

### Session 3 - 2026-02-19

Completed:

- Added canonical permission catalog in `@commune/permissions` with integrity checks to prevent missing/duplicate bit definitions.
- Exposed catalog over authenticated gateway endpoint `GET /api/v1/permissions/catalog`.
- Added integration coverage for the catalog endpoint in `apps/gateway/src/__integration__/permissions.test.ts`.
- Refactored web role and channel permission grids to render dynamically from the backend catalog (`apps/web/src/stores/roles.ts`, `PermissionGrid`, `ChannelPermissionGrid`).

Next:

- Execute Phase 6 cleanup (remove legacy fallback once projection + route coverage is strong enough).

### Session 4 - 2026-02-19

Completed:

- Removed `PERMISSION_LEGACY_FALLBACK` runtime fallback paths from gateway/chat permission resolution.
- Removed legacy role/override recomputation fallback code from permission reads and made projection lookups authoritative.
- Kept fail-closed behavior when channel overrides exist but channel projection rows are missing.

Next:

- Finalize Phase 6 step 12 source-of-truth decision.

### Session 5 - 2026-02-19

Completed:

- Finalized source-of-truth decision: projection tables remain derived caches in v1.
- Confirmed role assignment + override tables remain authoritative write path.
- Updated docs/task packet/changelog to reflect Phase 6 completion.

Next:

- Monitor projection freshness and route-policy coverage as ongoing operational work.

### Session 6 - 2026-02-19

Completed:

- Added gateway projection freshness monitor job with missing-row and staleness checks.
- Wired monitor startup in gateway runtime with env-configurable interval/threshold.
- Added monitor unit tests and updated feature/architecture docs.

Next:

- Tune monitor thresholds and alert routing based on production baseline.
