# Task Packet: CHORE-web-components-domain-organization-phase7-ai

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase7-ai
- `title`: Web components organization phase 7 (ai domain)
- `mode`: mixed
- `owner_agent`: codex
- `created_at`: 2026-02-17
- `status`: done
- `priority`: P2
- `risk_level`: low

## Scope

- `scope_paths`:
  - `apps/web/src/components`
  - `apps/web/src/App.tsx`
  - `apps/web/src/components/chat/MessageItem`
- `out_of_scope`:
  - behavior/UI changes
  - non-ai domain component moves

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
  - `CHORE-web-components-domain-organization-phase4-chat`
  - `CHORE-web-components-domain-organization-phase5-auth`
  - `CHORE-web-components-domain-organization-phase6-admin`

## Execution Plan

1. Move AI-related component folders under `apps/web/src/components/ai/`.
2. Add AI barrel export and update app/chat imports.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] AI-related component directories moved under `apps/web/src/components/ai/`.
- [x] Imports compile with no behavioral changes.
- [x] Web package checks pass after refactor.

## Validation

- `acceptance_checks`:
  - [x] `pnpm --filter @commune/web lint`
  - [x] `pnpm --filter @commune/web test`
  - [x] `pnpm --filter @commune/web typecheck`
  - [ ] migration validation (if applicable)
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
  - structural move + import updates
  - validation results

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - `AgentSidebar`, `AgentDetailPanel`, `ArtifactBrowser`, `ArtifactViewer`, and `ComponentBlocks` moved under `apps/web/src/components/ai/`.
  - Added `apps/web/src/components/ai/index.ts` and updated app/chat imports to the AI domain barrel.
  - Web validation checks passed (`lint`, `typecheck`, `build`, and `test`).
- unresolved:
  - none
