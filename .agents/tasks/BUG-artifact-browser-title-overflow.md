# Task Packet: BUG-artifact-browser-title-overflow

## Metadata

- `task_id`: BUG-artifact-browser-title-overflow
- `title`: Prevent artifact title overflow/clipping in artifact list cards
- `mode`: implement
- `owner_agent`: codex
- `created_at`: 2026-02-17
- `status`: done
- `priority`: P2
- `risk_level`: low

## Scope

- `scope_paths`:
  - `apps/web/src/components/ArtifactBrowser/ArtifactBrowser.module.css`
- `out_of_scope`:
  - `apps/web/src/components/ArtifactViewer/*`
  - global design-system button rules

## Inputs

- user request:
  - Artifact titles in the artifacts list overflow when long.
- related docs:
  - `AGENTS.md`
  - `.agents/TASK_TEMPLATE.md`
- dependencies:
  - none

## Execution Plan

1. Fix artifact card flex alignment so children are stretched, not centered by global button rules.
2. Ensure title can shrink inside card without overflow clipping issues.
3. Run targeted web tests/typecheck and document results.

## Acceptance Criteria

- [x] Long artifact titles do not overflow outside artifact cards.
- [x] Card title truncation/ellipsis remains visually correct.
- [x] Relevant checks for touched scope pass or are documented with exact reasons.

## Validation

- `acceptance_checks`:
  - [x] `pnpm lint` (passes; warnings only)
  - [x] `pnpm test` (passes)
  - [ ] `pnpm typecheck` (fails due pre-existing unrelated errors in a legacy service package)
  - [x] migration validation (if applicable) (not applicable; no migration changes)
- `additional_checks`:
  - [x] `pnpm -C apps/web typecheck`
  - [x] `pnpm -C apps/web test -- src/components/ArtifactBrowser/ArtifactBrowser.test.ts`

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
  - Updated artifact card layout to override global button alignment so card content stretches to full width.
  - Added width shrink guard on title to keep ellipsis/truncation inside card bounds.
  - Validation run: `pnpm lint`, `pnpm test`, `pnpm typecheck`, and scoped web checks.
  - `pnpm typecheck` failures are pre-existing in a legacy service package and unrelated to this CSS-only change.

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - Artifact titles in artifact list cards no longer overflow/clip due centered flex alignment from global button styles.
- unresolved:
  - Full monorepo `pnpm typecheck` still fails from existing legacy package type errors outside this task scope.
