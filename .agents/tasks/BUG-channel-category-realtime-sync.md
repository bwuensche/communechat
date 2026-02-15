# Task Packet: BUG-channel-category-realtime-sync

## Metadata

- `task_id`: BUG-channel-category-realtime-sync
- `title`: Fix live channel/category creation sync across clients
- `mode`: implement
- `owner_agent`: codex
- `created_at`: 2026-02-15
- `status`: done
- `priority`: P1
- `risk_level`: medium

## Scope

- `scope_paths`:
  - `apps/gateway/src/ws/connection-manager.ts`
  - `apps/gateway/src/routes/invite-routes.ts`
  - `apps/gateway/src/routes/server-routes.ts`
  - `apps/gateway/src/ws/connection-manager.test.ts`
  - `apps/gateway/src/routes/invite-routes.test.ts`
- `out_of_scope`:
  - `apps/web/*`
  - `BACKLOG.md`
  - `WHATS_NEW.md`

## Inputs

- user request:
  - Other users do not see newly created categories/channels until page reload.
- related docs:
  - `AGENTS.md`
  - `.agents/TASK_TEMPLATE.md`
- dependencies:
  - none

## Execution Plan

1. Verify event production and delivery path for channel/category create operations.
2. Patch the broken handoff point and keep event payloads/server scoping consistent.
3. Add or update tests for create-event handling in non-creator clients.
4. Run validation checks and document any gaps.

## Acceptance Criteria

- [x] Creating a category updates connected other clients without manual reload.
- [x] Creating a channel updates connected other clients without manual reload.
- [x] Regression coverage exists for the fixed path.

## Validation

- `acceptance_checks`:
  - [x] `pnpm lint`
  - [ ] `pnpm test` (fails in unrelated gateway tests due Redis/mock issues)
  - [ ] `pnpm typecheck` (fails in unrelated services/plugins and gateway baseline)
  - [x] migration validation (not applicable)
- `additional_checks`:
  - [x] `pnpm -C apps/gateway test -- invite-routes.test.ts connection-manager.test.ts`

## Documentation Impact

- [ ] `docs/features/*` updated (not needed)
- [ ] `docs/architecture/*` updated (not needed)
- [ ] `BACKLOG.md` updated (not needed)
- [ ] `WHATS_NEW.md` updated (not needed)
- [ ] `LEARNINGS.md` updated (not needed)

## Handoff

- `handoff_to`: none
- `handoff_reason`: none
- `handoff_artifacts`:
  - Added dynamic WebSocket server subscription updates when membership changes after connection.
  - Wired invite join + server create/leave/delete routes to update socket subscriptions.
  - Added regression tests for dynamic membership subscription behavior and invite route hookup.
  - Checks run: targeted gateway tests pass; full lint passes; full test/typecheck have pre-existing unrelated failures.

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Connected users now pick up server subscriptions as membership changes, removing reload requirement for real-time channel/category CRUD updates.
- unresolved:
  - Baseline unrelated failures in full `pnpm test` and full `pnpm typecheck` remain outside this task scope.
