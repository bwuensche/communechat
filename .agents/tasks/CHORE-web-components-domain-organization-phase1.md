# Task Packet: CHORE-web-components-domain-organization-phase1

## Metadata

- `task_id`: CHORE-web-components-domain-organization-phase1
- `title`: Web components organization phase 1 (barrels + DM domain)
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
  - `CONVENTIONS.md`
- `out_of_scope`:
  - behavioral UI changes
  - non-DM domain moves

## Inputs

- user request:
  - Propose and start implementing better organization for currently flat web components directory.
- related docs:
  - `AGENTS.md`
  - `CONVENTIONS.md`
- dependencies:
  - none

## Execution Plan

1. Add missing `index.ts` barrels in component folders that currently require deep imports.
2. Create `apps/web/src/components/dm/` and move DM-related components into it.
3. Update imports to new DM paths and add a domain barrel.
4. Run lint/test/typecheck and record outcomes.

## Acceptance Criteria

- [x] DM component directories moved under `apps/web/src/components/dm/` with compiling imports.
- [x] Previously missing component barrel exports added.
- [x] No behavior changes; only structure/import refactor.

## Validation

- `acceptance_checks`:
  - [x] `pnpm lint`
  - [ ] `pnpm test` (fails in existing `@commune/gateway` tests, unrelated to this change)
  - [ ] `pnpm typecheck` (fails in existing legacy package type errors, unrelated to this change)
  - [x] migration validation (not applicable)
- `additional_checks`:
  - [x] `pnpm --filter web build`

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
  - moved DM components into `apps/web/src/components/dm/*` and added `apps/web/src/components/dm/index.ts`
  - added missing `index.ts` barrels for previously deep-imported components
  - updated `apps/web/src/App.tsx` imports to barrel/domain paths
  - updated `CONVENTIONS.md` with component domain organization rules
  - validation: root lint pass; root test/typecheck fail on unrelated pre-existing packages; web lint/test/typecheck/build pass

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Component organization phase 1 completed with DM domain extraction and barrel normalization.
- unresolved:
  - Monorepo-level `pnpm test` and `pnpm typecheck` are not green due to pre-existing failures in gateway/legacy packages.
