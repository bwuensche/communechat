# Task Packet: BUG-human-presence-privacy-30m

## Metadata

- `task_id`: BUG-human-presence-privacy-30m
- `title`: Stabilize human presence status and enforce activity visibility privacy
- `mode`: mixed
- `owner_agent`: codex
- `created_at`: 2026-02-17
- `status`: done
- `priority`: P1
- `risk_level`: medium

## Scope

- `scope_paths`:
  - `apps/gateway/src/services/presence-service.ts`
  - `apps/gateway/src/ws/presence-handlers.ts`
  - `apps/gateway/src/routes/presence-routes.ts`
  - `apps/gateway/src/routes/user-routes.ts`
  - `apps/gateway/src/services/auth-service.ts`
  - `packages/db/src/schema.ts`
  - `packages/db/migrations/*`
  - `packages/types/src/entities/index.ts`
  - `apps/web/src/components/UserSettings/PrivacyTab.tsx`
  - `apps/web/src/stores/auth.ts`
  - related tests
- `out_of_scope`:
  - `services/chat/*`
  - `friends/relationship model redesign`

## Inputs

- user request:
  - Human users should not flap online/offline while active; show online when active in last 30 minutes, otherwise idle/offline; only show activity status to users allowed by the owner privacy setting.
- related docs:
  - `AGENTS.md`
  - `.agents/TASK_TEMPLATE.md`
  - `docs/features/f008-presence-status.md`
  - `docs/features/f019-user-settings.md`
- dependencies:
  - none

## Execution Plan

1. Fix presence activity handling so active users do not re-enter offline due Redis key/status drift.
2. Update presence inactivity windows to match 30-minute online expectation.
3. Add persisted user privacy setting for activity visibility and enforce it in presence endpoints.
4. Wire privacy setting from settings UI into persisted profile updates.
5. Add/adjust tests for presence service and privacy validation/enforcement behavior.

## Acceptance Criteria

- [x] Active human users do not flip to offline while they are active and sending events.
- [x] Presence logic uses a 30-minute activity window before idle transition.
- [x] Presence for other users is returned only when requester is allowed by target privacy setting.
- [x] Privacy setting changes in UI persist to backend profile data.
- [x] Regression tests cover fixed paths.

## Validation

- `acceptance_checks`:
  - [ ] `pnpm lint` (targeted eslint run only; warnings present, no errors)
  - [x] `pnpm test` (targeted suites for changed files)
  - [ ] `pnpm typecheck` (full gateway typecheck has pre-existing unrelated failures)
  - [x] migration validation (if applicable)
- `additional_checks`:
  - [x] `pnpm -C apps/gateway test -- src/services/presence-service.test.ts src/routes/presence-routes.test.ts src/routes/user-routes.test.ts src/ws/connection-manager.test.ts`
  - [x] `pnpm -C apps/web test -- src/stores/presence.test.ts src/stores/auth.test.ts`
  - [x] `pnpm -C apps/web typecheck`
  - [x] `pnpm -C packages/db typecheck`
  - [x] `pnpm -C packages/types typecheck`
  - [x] `pnpm -C packages/db run validate-migrations`

## Documentation Impact

- [ ] `docs/features/*` updated (if needed)
- [ ] `docs/architecture/*` updated (if needed)
- [ ] `BACKLOG.md` updated (if needed)
- [ ] `WHATS_NEW.md` updated (if needed)
- [ ] `LEARNINGS.md` updated (if needed)

## Handoff

- `handoff_to`: none
- `handoff_reason`: none
- `handoff_artifacts`:
  - Presence activity window increased to 30 minutes and activity recovery now restores online status when stale/offline state is detected.
  - Presence REST endpoints now enforce privacy visibility (`everyone`, `friends`, `nobody`) and return offline placeholders when not allowed.
  - Presence WebSocket updates now include privacy audience lists; connection manager filters recipients server-side before forwarding to clients.
  - Added persisted privacy field (`users.show_activity_status`) with migration `0030_add_presence_visibility.sql`.
  - Privacy settings UI now syncs `showActivityStatus` to backend profile updates.
  - Added regression tests for presence route privacy behavior.

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Presence status is stable for active humans with 30-minute activity semantics, and visibility is now privacy-gated in API and real-time fanout.
- unresolved:
  - Full `pnpm -C apps/gateway typecheck` still fails due pre-existing unrelated issues outside this task scope.
