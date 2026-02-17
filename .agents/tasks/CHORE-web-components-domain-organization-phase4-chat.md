# Task Packet: CHORE-web-components-domain-organization-phase4-chat

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase4-chat
- `title`: Web components organization phase 4 (chat domain)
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
  - non-chat domain moves

## Inputs

- user request:
  - Continue component directory organization work.
- related docs:
  - `AGENTS.md`
  - `CONVENTIONS.md`
- dependencies:
  - `CHORE-web-components-domain-organization-phase1`
  - `CHORE-web-components-domain-organization-phase2-voice`
  - `CHORE-web-components-domain-organization-phase3-server`

## Execution Plan

1. Move chat-related component folders under `apps/web/src/components/chat/`.
2. Add chat domain barrel export and update app/component imports.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] Chat-related component directories moved under `apps/web/src/components/chat/`.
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
  - moved chat-related component folders under `apps/web/src/components/chat/*`
  - added `apps/web/src/components/chat/index.ts` domain barrel
  - updated `apps/web/src/App.tsx` imports to `./components/chat`
  - updated moved component/test files for deeper relative paths to stores/hooks/lib/utils
  - updated cross-domain imports in DM and ComponentBlocks to new chat paths
  - validation: web lint/test/typecheck/build pass (lint warnings pre-existing)

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Chat domain extraction completed as phase 4 without behavior changes.
- unresolved:
  - none
