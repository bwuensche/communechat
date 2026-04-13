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
