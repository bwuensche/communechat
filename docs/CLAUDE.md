# Documentation (docs/)

Rules for editing and creating documentation files.

## Directory Structure

| Directory       | Purpose                            | Naming Convention                  | Template      |
| --------------- | ---------------------------------- | ---------------------------------- | ------------- |
| `features/`     | Feature specs (what + why + AC)    | `fXXX-feature-name.md` (lowercase) | First 3 lines |
| `plans/`        | Implementation plans               | `FXXX-feature-name.md` (uppercase) | `TEMPLATE.md` |
| `adr/`          | Architecture Decision Records      | `NNN-descriptive-title.md`         | `TEMPLATE.md` |
| `concepts/`     | Reusable patterns & abstractions   | `concept-name.md`                  | `TEMPLATE.md` |
| `architecture/` | System design (split-file indexes) | See split structure below          | —             |
| `guides/`       | How-to walkthroughs                | `topic-name.md`                    | —             |
| `handoffs/`     | Downstream update contracts        | `FXXX-downstream.md` (uppercase)   | See below     |
| `reviews/`      | Audits, architecture reviews       | `topic-date.md`                    | —             |
| `designs/`      | UI/UX design specs                 | `FXXX/` subdirectory               | —             |
| `research/`     | Investigation notes                | free-form                          | —             |

## Architecture Split-File Pattern

COMPONENTS.md and DATA_MODEL.md are **indexes only** — they link to per-topic files:

- `architecture/components/{service}.md` — one file per component (gateway, web, chat-service, etc.)
- `architecture/data-model/{domain}.md` — one file per domain (core, messaging, dm, admin, etc.)

**Rules**:

- Edit the specific split file, never the index (COMPONENTS.md / DATA_MODEL.md)
- Update the index table (line count, description) only when adding/removing a file
- Other architecture files (OVERVIEW.md, DEPENDENCIES.md, INTEGRATIONS.md) are standalone

## Feature Docs

Header format (must be first line + metadata line):

```
# Feature: Human-Readable Name

**ID**: FXXX | **Status**: 📋 Planned | 🚧 In Progress | ✅ Done | ❌ Cut | **Priority**: P0-P3 | **Size**: S/M/L/XL
```

- Feature IDs are reserved from BACKLOG.md's "Next Available Feature ID"
- Use lowercase `f` in filenames (`f044-genui-component-messages.md`)
- Acceptance criteria use `- [ ]` checkboxes (check them as they're met)

## Plans

- Use `TEMPLATE.md` — do not freestyle the structure
- Filename uses uppercase `F` (`F045-native-agent-integration.md`)
- Status progression: Draft → In Review → Approved → Completed
- Always fill the Execution Log section as work progresses

## ADRs

- Number sequentially (check existing files for the next number)
- Use `TEMPLATE.md` — always include Alternatives Considered
- Status: Proposed → Accepted (or Rejected/Deprecated)
- Create an ADR when: adding dependencies, changing module structure, choosing between valid approaches, deviating from patterns

## Handoffs

Downstream consumers of the gateway API (`openclaw-commune/` plugin, `tools/commune-cli/` CLI) live outside the feature implementation loop. When a feature changes the API surface, write a handoff so a follow-up session can update them without re-deriving the change.

**Write a handoff when** any of the following change in the gateway:

- REST routes (added / removed / path / method / request or response shape)
- WebSocket events (new event types, payload changes)
- Shared types in `packages/types/` consumed by either downstream
- Authentication, CSRF, or rate-limit rules that affect callers

**Skip** when changes are internal-only (DB schema not exposed, service-layer refactors, frontend-only, etc.).

**File**: `docs/handoffs/FXXX-downstream.md` (uppercase `F`). One handoff per feature.

**Required sections**:

```
# Downstream Handoff: FXXX — Feature Name

**Status**: 📋 Pending | 🚧 In Progress | ✅ Done (per consumer — see checkboxes)
**Gateway PR / Commit**: <link or SHA>
**Written**: YYYY-MM-DD

## API Surface Change Summary

<Bullet list of every added/changed/removed endpoint, WS event, and type.>

## openclaw-commune plugin (`openclaw-commune/`)

**Update required**: yes | no (with reason)
**Files likely affected**: <paths>
**Action checklist**:

- [ ] <specific thing the plugin session must do>
- [ ] <tests to add/update>

## commune-cli (`tools/commune-cli/`)

**Update required**: yes | no (with reason)
**Files likely affected**: <paths>
**Action checklist**:

- [ ] <specific commands/flags to add/update>
- [ ] <schema.json regeneration if schema shape changed>

## Verification

How to confirm each downstream still works after its update (CLI smoke test, plugin integration test, etc.).
```

A follow-up session uses this doc as the single source of truth for what must change downstream. When each consumer is updated, tick its checkboxes and update the top-level status. The handoff may be closed (archived by status) once both consumers are `✅ Done`.

## Cross-Referencing

- Feature docs reference ADRs and plans: `See [ADR-010](../adr/010-genui-jsonb-components.md)`
- Plans reference feature specs: `Read feature spec: [docs/features/fXXX-*.md](link)`
- Use relative paths between docs (e.g., `../concepts/rate-limiting.md`)

## Slash Commands for Docs

Use these instead of manually searching:

- `/docs-context FXXX` — reading list before implementing a feature
- `/docs-touched` — what docs need updating after code changes
- `/docs-validate` — find broken links, orphaned docs
- `/docs-quality` — score documentation effectiveness
