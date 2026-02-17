# Task Packet: CHORE-web-components-domain-organization-phase11-audit

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase11-audit
- `title`: Web components organization phase 11 (audit panel domain move)
- `mode`: mixed
- `owner_agent`: codex
- `created_at`: 2026-02-17
- `status`: done
- `priority`: P2
- `risk_level`: low

## Scope

- `scope_paths`:
  - `apps/web/src/components`
- `out_of_scope`:
  - behavior/UI changes
  - non-audit component moves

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

## Execution Plan

1. Move `AuditLogPanel` under `apps/web/src/components/server/`.
2. Update internal relative imports and server barrel exports.
3. Run web lint/test/typecheck/build and record outcomes.

## Acceptance Criteria

- [x] Audit panel directory moved under `apps/web/src/components/server/`.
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
  - `AuditLogPanel` moved to `apps/web/src/components/server/AuditLogPanel/`.
  - Updated `apps/web/src/components/server/AuditLogPanel/AuditLogPanel.tsx` store import path and added server barrel export in `apps/web/src/components/server/index.ts`.
  - Web validation checks passed (`lint`, `typecheck`, `build`, and `test`).
- unresolved:
  - none
