# Task Packet: CHORE-web-components-domain-organization-phase12-admin-lowercase

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase12-admin-lowercase
- `title`: Web components organization phase 12 (normalize admin domain naming)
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
  - behavior/UI changes
  - non-admin domain moves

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
  - `CHORE-web-components-domain-organization-phase10-ui`
  - `CHORE-web-components-domain-organization-phase11-audit`

## Execution Plan

1. Rename `apps/web/src/components/Admin` to `apps/web/src/components/admin`.
2. Update all web imports from `components/Admin` to `components/admin`.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] Admin domain directory renamed to lowercase `apps/web/src/components/admin`.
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
  - structural rename + import updates
  - validation results

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Renamed `apps/web/src/components/Admin` to `apps/web/src/components/admin`.
  - Updated web imports from `components/Admin` to `components/admin`.
  - Web validation checks passed (`lint`, `typecheck`, `build`, and `test`).
- unresolved:
  - none
