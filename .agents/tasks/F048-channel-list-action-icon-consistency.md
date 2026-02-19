# Task Packet: F048-channel-list-action-icon-consistency

## Metadata

- `task_id`: F048-channel-list-action-icon-consistency
- `title`: Align channel action icon styling
- `mode`: implement
- `owner_agent`: codex
- `created_at`: 2026-02-19
- `status`: in_progress
- `priority`: P2
- `risk_level`: low

## Scope

- `scope_paths`:
  - `apps/web/src/components/server/ChannelList/ChannelList.module.css`
- `out_of_scope`:
  - server/channel business logic

## Inputs

- user request:
  - normalize edit-channel icon styling to match create-channel plus icon in channel list
- related docs:
  - `.claude/skills/frontend-design/SKILL.md`
- dependencies:
  - none

## Execution Plan

1. Compare icon action styles in `ChannelList`.
2. Align edit button size, color, and hover states with plus icon styling.
3. Preserve existing interaction behavior and visibility rules.

## Acceptance Criteria

- [ ] Edit icon uses same visual treatment as add-channel plus icon.
- [ ] Hover and click behavior for edit remains unchanged.
- [ ] No functional channel edit behavior changes.

## Validation

- `acceptance_checks`:
  - Not run (styling-only change; no verification requested).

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
  - Channel list icon style cleanup only

## Escalation

- `requires_human_approval`: no
- `escalation_reason`: none

## Final Summary

- outcome:
  - pending
- unresolved:
  - none
