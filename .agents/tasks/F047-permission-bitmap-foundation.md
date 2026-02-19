# Task Packet: F047-permission-bitmap-foundation

## Metadata

- `task_id`: F047-permission-bitmap-foundation
- `title`: Scoped permission bitmap redesign (foundation + catalog/ui rollout)
- `mode`: mixed
- `owner_agent`: codex
- `created_at`: 2026-02-18
- `status`: completed
- `priority`: P0
- `risk_level`: high

## Scope

- `scope_paths`:
  - `docs/plans`
  - `docs/features/f005-roles-permissions.md`
  - `docs/architecture/data-model/permissions.md`
  - `docs/architecture/DATA_MODEL.md`
  - `packages/db/src/schema.ts`
  - `packages/db/migrations`
  - `apps/gateway/src/lib/permissions.ts`
  - `services/chat/src/lib/permissions.ts`
  - `apps/gateway/src/lib/permissions-projection.ts`
  - `apps/gateway/src/services/role-service.ts`
  - `apps/gateway/src/services/member-service.ts`
  - `apps/gateway/src/services/channel-override-service.ts`
  - `apps/gateway/src/services/server-service.ts`
  - `apps/gateway/src/routes/route-security.ts`
  - `apps/gateway/src/routes/role-routes.ts`
  - `apps/gateway/src/__integration__/permissions.test.ts`
  - `apps/gateway/src/jobs/permission-projection-monitor.ts`
  - `apps/gateway/src/jobs/permission-projection-monitor.test.ts`
  - `apps/gateway/src/index.ts`
  - `scripts/validate-route-security.ts`
  - `packages/permissions/src/catalog.ts`
  - `packages/permissions/src/catalog.test.ts`
  - `packages/permissions/src/index.ts`
  - `apps/web/src/stores/roles.ts`
  - `apps/web/src/components/server/PermissionGrid/PermissionGrid.tsx`
  - `apps/web/src/components/server/ChannelPermissionGrid/ChannelPermissionGrid.tsx`
  - `BACKLOG.md`
  - `WHATS_NEW.md`
  - `package.json`
- `out_of_scope`:
  - complete UI replacement for permission management

## Inputs

- user request:
  - Replace role/permission model with a faster bitmap-based system (global, server, channel scopes), with secure/easy-to-extend checks and API-route guard validation support.
  - Break this into a plan, document it, then start implementation.
  - Include docs updates (including role feature doc) and a Drizzle migration script.
- related docs:
  - `AGENTS.md`
  - `docs/features/f005-roles-permissions.md`
  - `docs/concepts/permission-system.md`
  - `docs/architecture/data-model/permissions.md`
- dependencies:
  - none

## Execution Plan

1. Document target architecture and phased rollout for scoped bitmap permissions.
2. Update role feature and data-model docs to reflect the new system and migration intent.
3. Add initial DB schema + migration for scoped permission bitmap storage and indexing.
4. Validate migration metadata and record parallelizable implementation follow-ups.
5. Add projection recompute and projection-first runtime reads in gateway/chat.
6. Add route-security policy manifest + validator and wire it into lint/CI.
7. Add canonical permission catalog + API exposure + dynamic role/channel permission UI rendering.
8. Remove legacy permission fallback code and enforce projection-authoritative reads.
9. Finalize source-of-truth decision for projection tables and update project docs/changelog.
10. Add projection freshness monitoring/alert logging and wire it into gateway startup.

## Acceptance Criteria

- [x] Plan doc exists with phased execution and route-security lint design.
- [x] Role feature doc references the new bitmap direction and rollout.
- [x] Architecture data model docs include new permission bitmap tables.
- [x] Drizzle migration SQL + journal entry added and validated.
- [x] Projection recompute hooks and projection-first read paths are implemented.
- [x] Gateway route-security manifest + validator are implemented and passing.
- [x] Canonical permission catalog + catalog API + dynamic permission grids are implemented.
- [x] Legacy fallback code removed; projection reads are authoritative and fail closed.
- [x] Source-of-truth decision documented: projections remain derived caches in v1.
- [x] Projection freshness monitor implemented with tests and startup wiring.

## Validation

- `acceptance_checks`:
  - [x] `pnpm lint`
  - [x] `pnpm test`
  - [x] `pnpm typecheck`
  - [x] migration validation (if applicable)
  - [x] `pnpm validate:route-security`
- `additional_checks`:
  - [x] `pnpm --filter @commune/db typecheck`
  - [x] `pnpm --filter @commune/permissions test`
  - [x] `pnpm --filter @commune/db validate-migrations`

## Documentation Impact

- [x] `docs/features/*` updated (if needed)
- [x] `docs/architecture/*` updated (if needed)
- [x] `BACKLOG.md` updated (if needed)
- [x] `WHATS_NEW.md` updated (if needed)
- [ ] `LEARNINGS.md` updated (if needed)

## Handoff

- `handoff_to`: none
- `handoff_reason`: none
- `handoff_artifacts`:
  - plan + docs update
  - migration/sql + schema changes
  - projection recompute + projection-first read-path implementation
  - route-security manifest + validator + lint integration
  - canonical permission catalog + authenticated catalog endpoint + dynamic web permission grids
  - projection-authoritative permission reads with legacy fallback code removed
  - phase-6 source-of-truth decision documented across plan/feature/architecture/backlog/changelog
  - projection freshness monitor job added for missing/stale projection alerting

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Added scoped permission bitmap foundation docs and migration plan (`F047`).
  - Added schema + migration for `user_global_permissions`, `member_server_permissions`, and `member_channel_permissions` with backfill from existing role/override data.
  - Added projection recompute helper + hooks and switched gateway/chat permission reads to projection-first behavior.
  - Added explicit route security contracts and static validator for mounted gateway routes.
  - Added canonical permission catalog (`packages/permissions/src/catalog.ts`) and exposed it via `GET /api/v1/permissions/catalog`.
  - Refactored web role/channel permission grids to render from catalog metadata instead of hardcoded permission groups.
  - Removed `PERMISSION_LEGACY_FALLBACK` fallback code paths and made gateway/chat permission reads projection-authoritative with fail-closed behavior for missing overridden-channel projections.
  - Finalized Phase 6 decision: projection tables remain derived caches in v1 while role/member-role/channel-override tables remain write-source-of-truth.
  - Added gateway projection freshness monitor with environment-configurable interval/staleness thresholds and unit tests.
- unresolved:
  - none
