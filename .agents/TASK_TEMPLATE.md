# Task Packet: <TASK_ID>

Use this packet for any non-trivial task. Keep it short and concrete.

## Metadata

- `task_id`: <FXXX-or-custom-id>
- `title`: <short task title>
- `mode`: implement | test | review | docs | mixed
- `owner_agent`: openclaw | claude | codex | human
- `created_at`: YYYY-MM-DD
- `status`: draft | in_progress | handoff | blocked | done
- `priority`: P0 | P1 | P2 | P3
- `risk_level`: low | medium | high

## Scope

- `scope_paths`:
  - `<path-1>`
  - `<path-2>`
- `out_of_scope`:
  - `<path-or-concern>`

## Inputs

- user request:
  - <copy concise requirement>
- related docs:
  - <path>
  - <path>
- dependencies:
  - <task-id or none>

## Execution Plan

1. <step>
2. <step>
3. <step>

## Acceptance Criteria

- [ ] <criterion 1>
- [ ] <criterion 2>
- [ ] <criterion 3>

## Validation

- `acceptance_checks`:
  - [ ] `pnpm lint`
  - [ ] `pnpm test`
  - [ ] `pnpm typecheck`
  - [ ] migration validation (if applicable)
- `additional_checks`:
  - [ ] <optional check>

## Documentation Impact

- [ ] `docs/features/*` updated (if needed)
- [ ] `docs/architecture/*` updated (if needed)
- [ ] `BACKLOG.md` updated (if needed)
- [ ] `WHATS_NEW.md` updated (if needed)
- [ ] `LEARNINGS.md` updated (if needed)

## Handoff

- `handoff_to`: openclaw | claude | codex | human | none
- `handoff_reason`: <why handoff is needed or "none">
- `handoff_artifacts`:
  - <diff summary>
  - <open risks>
  - <checks run + results>

## Escalation

- `requires_human_approval`: yes | no
- `escalation_reason`: <required if yes>

## Final Summary

- outcome:
  - <what changed>
- unresolved:
  - <remaining issue or "none">
