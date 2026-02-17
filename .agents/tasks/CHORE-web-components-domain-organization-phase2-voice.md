# Task Packet: CHORE-web-components-domain-organization-phase2-voice

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase2-voice
- `title`: Web components organization phase 2 (voice domain)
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
  - non-voice domain moves

## Inputs

- user request:
  - Continue component directory organization work.
- related docs:
  - `AGENTS.md`
  - `CONVENTIONS.md`
- dependencies:
  - `CHORE-web-components-domain-organization-phase1`

## Execution Plan

1. Move voice/stream/screen-share component folders under `apps/web/src/components/voice/`.
2. Add domain barrel export and update app-level/component-level imports.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] Voice-related component directories moved under `apps/web/src/components/voice/`.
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
  - moved voice/stream/screen-share component folders under `apps/web/src/components/voice/*`
  - added `apps/web/src/components/voice/index.ts` domain barrel
  - updated `apps/web/src/App.tsx` and `apps/web/src/components/ChannelList/ChannelList.tsx` imports
  - updated moved component/test files for deeper relative paths to stores/services
  - validation: web lint/test/typecheck/build pass (lint warnings pre-existing)

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Voice domain extraction completed as phase 2 without behavior changes.
- unresolved:
  - none
