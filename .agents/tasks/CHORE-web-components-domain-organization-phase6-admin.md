# Task Packet: CHORE-web-components-domain-organization-phase6-admin

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase6-admin
- `title`: Web components organization phase 6 (admin domain)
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
- `out_of_scope`:
  - behavior or UI changes
  - non-admin component domains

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

## Execution Plan

1. Move admin-related component folders under `apps/web/src/components/Admin/`.
2. Add admin barrel export and update admin page imports.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] Admin-related component directories moved under `apps/web/src/components/Admin/`.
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
  - `ActivityTimeline` and `KeyboardShortcutsModal` moved under `apps/web/src/components/Admin/` as admin-domain components.
  - Added `apps/web/src/components/Admin/index.ts` and updated admin pages to import from the admin barrel.
  - Web validation checks passed (`lint`, `typecheck`, `build`, and `test`).
- unresolved:
  - none
