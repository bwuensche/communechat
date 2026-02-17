# Task Packet: CHORE-web-components-domain-organization-phase10-ui

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase10-ui
- `title`: Web components organization phase 10 (ui domain)
- `mode`: mixed
- `owner_agent`: codex
- `created_at`: 2026-02-17
- `status`: done
- `priority`: P2
- `risk_level`: low

## Scope

- `scope_paths`:
  - `apps/web/src/components`
  - `apps/web/src/pages/Admin`
  - `apps/web/src/components/chat`
  - `apps/web/src/components/shell`
- `out_of_scope`:
  - behavior/UI changes
  - audit/log domain moves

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
  - `CHORE-web-components-domain-organization-phase7-ai`
  - `CHORE-web-components-domain-organization-phase8-shell`
  - `CHORE-web-components-domain-organization-phase9-profile`

## Execution Plan

1. Move UI utility component folders under `apps/web/src/components/ui/`.
2. Add UI barrel export and update page/component imports.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] UI utility component directories moved under `apps/web/src/components/ui/`.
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
  - `CommandAutocomplete`, `ConfirmationModal`, `FilterPanel`, and `Skeleton` moved to `apps/web/src/components/ui/`.
  - Added `apps/web/src/components/ui/index.ts` and updated admin/chat/shell consumers to use the UI domain barrel.
  - Web validation checks passed (`lint`, `typecheck`, `build`, and `test`).
- unresolved:
  - none
