---
name: feature
description: End-to-end feature development workflow with interactive requirements gathering, spec creation, architecture planning, parallelized agent implementation, verification, and documentation updates. Use when starting a new feature, implementing a BACKLOG item, or resuming an in-progress feature. Usage - /feature, /feature F011, /feature "user profiles"
---

Orchestrate the complete feature lifecycle: interview, spec, plan, implement (with agents), verify, document. Composes existing skills (`/docs-context`, `/feature-review`, `/docs-touched`, `/security-scan`, `/frontend-design`) and delegates to specialized agents (backend, frontend, realtime).

## Arguments

Optional:

- **Feature ID** (`F011`, `f011`, `011`) — load existing feature spec and resume/start implementation
- **Description** (free text, e.g., `"user profile pages"`) — start new feature with interview
- **No arguments** — prompt for feature ID or description

## Phase 0: Input Classification & Routing

1. **Parse input**:
   - If numeric or FXXX format: normalize to `FXXX`, load `docs/features/fXXX-*.md`
   - If free text: treat as new feature description, proceed to Phase 1
   - If empty: ask user via AskUserQuestion whether they want to start a new feature or work on an existing one

2. **Determine entry path**:

| Condition                          | Path                                           |
| ---------------------------------- | ---------------------------------------------- |
| New feature (no spec exists)       | Phase 1 → 2 → 3 → 4 → 5 → 6                    |
| Existing spec, no plan             | Load spec → Phase 3 → 4 → 5 → 6                |
| Existing spec + plan (in progress) | Load plan → Resume at last incomplete phase    |
| Existing spec + plan (completed)   | Report already done, ask if user wants changes |

3. **Check for existing plan**: Look for `docs/plans/FXXX-*.md`. If found and status is not "Completed", read the Execution Log to determine where to resume.

## Phase 1: Interview & Discovery

For new features only. Conduct a multi-turn interview to gather requirements across 3 rounds (core definition, scoping, constraints), then run discovery tasks in parallel.

Read `references/interview.md` for the full interview protocol.

**User gate**: None — flows directly into Phase 2.

## Phase 2: Feature Spec & Wireframe

Generate the feature spec from interview data and — for features with frontend work — create a quick wireframe mockup to validate understanding. The spec must also include an **Observability Plan** describing the signals (metrics / logs / audit) the feature will emit, per [docs/concepts/observability.md](../../../docs/concepts/observability.md) decision framework.

Read `references/spec.md` for spec creation, wireframe mockup instructions, and the approval template.

**User gate**: Present spec + wireframe (if applicable) for approval before continuing.

## Phase 3: Architecture, Design & Planning

Classify feature size (S/M/L). For M/L features, spawn architect and frontend-designer agents. Generate the implementation plan.

Read `references/planning.md` for size classification, architecture review, detailed HTML mockup creation, and plan generation.

**User gates** (up to two):

1. Design approval — review HTML mockups in browser (when frontend work exists)
2. Plan approval — review implementation plan and agent assignments

## Phase 4: Implementation (TDD)

Tests first, then code. The first implementation step (for any size) is generating the test scaffold — failing tests that define the contract. Then implement until green. Implementation must also emit the signals named in the Observability Plan — new metrics follow naming + bounded cardinality rules from [docs/concepts/observability.md](../../../docs/concepts/observability.md), and important logs use the correct pre-built logger from [docs/concepts/logging.md](../../../docs/concepts/logging.md).

- **S-size**: Lead writes a lightweight integration test file, then implements sequentially
- **M/L**: Lead generates the full test scaffold (integration + store + security), then spawns agents with their test file paths as success criteria
- **All agents**: May add tests, must NOT delete/skip pre-written tests

Read `references/implementation.md` for S-size sequential path, M/L agent spawn templates, and wiring instructions.
Read `references/test-scaffold.md` for the test generation protocol, patterns, and agent rules.

## Phase 5: Verification

Run automated checks (tests, lint), feature review, and conditional security scan. With TDD, most tests should already pass — this phase catches wiring issues and verifies no scaffold tests were deleted by agents.

Read `references/verification.md` for the check sequence, retry policy, and grade thresholds.

## Phase 6: Documentation & Wrap-up

Update all affected documentation, mark the feature as complete, and commit. If the feature added new Prometheus metrics or introduced important new log events, update the "important logs to monitor" / metrics reference section in [docs/concepts/observability.md](../../../docs/concepts/observability.md). If the feature touched the gateway API surface (REST routes, WebSocket events, or shared types in `packages/types/`), write a downstream handoff at `docs/handoffs/FXXX-downstream.md` so the `openclaw-commune` plugin and `commune-cli` can be updated in a follow-up session.

Read `references/documentation.md` for the doc update checklist, downstream handoff rules, and commit format.

## Error Recovery

Read `references/error-recovery.md` for handling test failures, review findings, and agent failures.

## Notes

- **MANDATORY**: Always use `AskUserQuestion` for all user-facing questions during the feature workflow — never inline questions as plain text. This applies to interview rounds, approval gates, clarifications, and any other point where user input is needed.
- This skill replaces the manual "Starting a Feature" workflow in CLAUDE.md
- For bug fixes, doc-only changes, or single-file refactors: do NOT use this skill. Follow the "Starting a Bug Fix" workflow instead.
- The plan file (`docs/plans/FXXX-*.md`) is the source of truth for progress tracking across sessions
- Always use existing templates — do not invent new formats for specs or plans
- Token efficiency: keep interview rounds focused, don't ask questions you can infer from the codebase

## Related Commands

- `/docs-context FXXX` — pre-implementation reading list (composed in Phase 1)
- `/feature-review FXXX` — quality gate (composed in Phase 5)
- `/docs-touched` — doc update checklist (composed in Phase 6)
- `/security-scan` — security audit (composed in Phase 5)
- `/frontend-design` — UI design & aesthetics (wireframes in Phase 2, detailed mockups in Phase 3, inline design for S-size in Phase 4)
