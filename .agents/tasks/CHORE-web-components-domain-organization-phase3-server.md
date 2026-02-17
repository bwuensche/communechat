# Task Packet: CHORE-web-components-domain-organization-phase3-server

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase3-server
- `title`: Web components organization phase 3 (server domain)
- `mode`: mixed
- `owner_agent`: codex
- `created_at`: 2026-02-17
- `status`: done
- `priority`: P2
- `risk_level`: medium

## Scope

- `scope_paths`:
  - `apps/web/src/components`
  - `apps/web/src/App.tsx`
- `out_of_scope`:
  - behavioral UI changes
  - non-server domain moves

## Inputs

- user request:
  - Continue component directory organization work.
- related docs:
  - `AGENTS.md`
  - `CONVENTIONS.md`
- dependencies:
  - `CHORE-web-components-domain-organization-phase1`
  - `CHORE-web-components-domain-organization-phase2-voice`

## Execution Plan

1. Move server/channel/settings related component folders under `apps/web/src/components/server/`.
2. Add server domain barrel export and update app/component imports.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] Server-related component directories moved under `apps/web/src/components/server/`.
- [x] Imports compile with no behavioral changes.
- [x] Web package checks pass after refactor.

## Validation

- `acceptance_checks`:
  - [x] `pnpm --filter @commune/web lint`
  - [x] `pnpm --filter @commune/web test`
  - [x] `pnpm --filter @commune/web typecheck`
  - [x] migration validation (not applicable)
- `additional_checks`:
  - [x] `pnpm --filter @commune/web build`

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
  - moved server/channel/settings component folders under `apps/web/src/components/server/*`
  - added `apps/web/src/components/server/index.ts` domain barrel
  - updated `apps/web/src/App.tsx` imports to `./components/server`
  - updated moved component/test files for deeper relative paths to stores/hooks/services
  - validation: web lint/typecheck/build pass; web test passed on rerun (one initial run had transient unhandled BroadcastChannel error)

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Server domain extraction completed as phase 3 without behavior changes.
- unresolved:
  - none
