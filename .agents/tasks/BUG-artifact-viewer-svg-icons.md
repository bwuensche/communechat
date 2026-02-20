# Task Packet: BUG-artifact-viewer-svg-icons

## Metadata

- `task_id`: BUG-artifact-viewer-svg-icons
- `title`: Fix collapsed SVG action icons in ArtifactViewer header
- `mode`: implement
- `owner_agent`: codex
- `created_at`: 2026-02-17
- `status`: done
- `priority`: P2
- `risk_level`: low

## Scope

- `scope_paths`:
  - `apps/web/src/components/ArtifactViewer/ArtifactViewer.module.css`
- `out_of_scope`:
  - `apps/web/src/components/ArtifactBrowser/*`
  - design-system global button/reset styling

## Inputs

- user request:
  - SVG icons for right-side ArtifactViewer buttons do not display; inspected SVG width computes to `0`.
- related docs:
  - `AGENTS.md`
  - `.agents/TASK_TEMPLATE.md`
- dependencies:
  - none

## Execution Plan

1. Confirm the CSS interaction collapsing icon width.
2. Patch ArtifactViewer icon-button styles to prevent zero-width content box.
3. Run targeted checks for web package and summarize outcome.

## Acceptance Criteria

- [x] ArtifactViewer header action SVGs render visibly at intended size.
- [x] No regressions to ArtifactViewer header layout.
- [x] Relevant checks for changed scope pass or are reported with exact reasons.

## Validation

- `acceptance_checks`:
  - [x] `pnpm lint` (passes; pre-existing warnings in other packages, no errors)
  - [x] `pnpm test` (passes)
  - [ ] `pnpm typecheck` (fails due pre-existing unrelated errors in a legacy service package)
  - [x] migration validation (if applicable) (not applicable; no migration changes)
- `additional_checks`:
  - [x] `pnpm -C apps/web typecheck`
  - [x] `pnpm -C apps/web test -- src/stores/artifacts.test.ts src/components/ArtifactBrowser/ArtifactBrowser.test.ts`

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
  - Added `padding: 0` to `.actionBtn` and `.closeBtn` in `ArtifactViewer` styles so icon buttons do not collapse SVG width to `0` under global button padding and `svg { max-width: 100% }`.
  - Validation run: `pnpm lint`, `pnpm test`, `pnpm typecheck`, `pnpm -C apps/web typecheck`, and targeted web tests for artifacts/browser.
  - `pnpm typecheck` failure is unrelated and pre-existing in a legacy service package (nullable/type mismatches).

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - ArtifactViewer icon button styles now explicitly zero out inherited button padding, preventing SVG width collapse and restoring visible header action icons.
- unresolved:
  - Full monorepo `pnpm typecheck` still fails from existing legacy package issues outside this task scope.
