# Agent Operating Contract

Shared operating contract for all coding agents in this repository.

## Purpose

This repository supports:

- OpenClaw as the coordinating project agent
- Claude Code as an implementation/review/testing/documentation agent
- Codex as an implementation/review/testing/documentation agent
- Humans as final decision-makers for priorities and high-risk approvals

Claude Code and Codex are peer-capable in this repo. Neither is restricted to reviewer-only or implementer-only work.

## Agent Roles

### OpenClaw (Coordinator)

- Owns user interaction and project-level orchestration
- Decomposes complex work into task packets
- Assigns work to Claude Code and/or Codex
- Ensures handoffs are explicit and auditable

### Claude Code and Codex (Execution Agents)

Both agents may perform all of the following:

- implement code changes
- add/update tests
- review patches and report findings
- update documentation
- run local checks

### Human

- Approves architecture and policy changes
- Resolves ambiguous requirements and conflicts
- Owns final merge/release decisions

## Work Modes

### Coordinated Mode (default for complex work)

OpenClaw creates task packets using `.agents/TASK_TEMPLATE.md` and assigns owners.

### Direct Mode (user starts Claude/Codex directly)

Direct sessions are valid. The active agent must still follow this contract and produce/update a task packet before opening a PR.

## Task Packet Requirement

All non-trivial work must have a task packet:

- File location: `.agents/tasks/<task-id>.md`
- Template: `.agents/TASK_TEMPLATE.md`
- Required fields:
  - `task_id`
  - `mode` (`implement`, `test`, `review`, `docs`, `mixed`)
  - `owner_agent`
  - `scope_paths`
  - `acceptance_checks`
  - `handoff_to` (or `none`)

## Branch and Commit Conventions

- Branch naming:
  - `agent/<agent>/<task-id>-<slug>`
  - Examples:
    - `agent/claude/F043-status-api`
    - `agent/codex/F043-status-api-tests`
- Commit message trailers (required):
  - `Agent: claude|codex|openclaw|human`
  - `Task: <task-id>`

## Coordination and Conflict Rules

- Do not run two agents in parallel on the same file set.
- If overlap is detected, OpenClaw (or the human) must re-scope and reassign before continuing.
- Single-writer policy for high-conflict files:
  - `BACKLOG.md`
  - `WHATS_NEW.md`
  - `docs/architecture/COMPONENTS.md` (index file)
  - `docs/architecture/DATA_MODEL.md` (index file)
  - Individual split files (`components/*.md`, `data-model/*.md`) are lower-conflict — coordinate if two agents need the same file

## Minimum Validation Before Handoff or PR

Unless explicitly waived in the task packet:

- `pnpm lint`
- `pnpm test`
- `pnpm typecheck`
- migration validation when touching `packages/db/migrations/*`

If a check cannot run, state exactly why and what was run instead.

## Review Expectations

Any agent review must include:

- Findings first, ordered by severity
- File and line references for each finding
- Explicit statement when no findings are present
- Residual risk/testing gaps

## Documentation Requirements

When behavior or interfaces change, update as applicable:

- `docs/features/*`
- `docs/architecture/*`
- `BACKLOG.md`
- `WHATS_NEW.md`
- `LEARNINGS.md` (for non-obvious incidents/fixes)

## Escalation Rules

Escalate to human before proceeding when:

- architectural direction is unclear
- security/privacy impact is non-trivial
- destructive migrations/data operations are required
- agent instructions conflict

## Source of Truth and Precedence

For agent workflow in this repo:

1. This file (`AGENTS.md`)
2. Task packet (`.agents/tasks/<task-id>.md`)
3. Existing project docs (`CLAUDE.md`, `CONVENTIONS.md`, architecture/feature docs)
