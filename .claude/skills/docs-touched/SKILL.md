---
name: docs-touched
description: After implementing changes, analyze which documentation needs updating. Shows a checklist based on files changed. Use after completing implementation work.
---

Analyze code changes and generate a checklist of documentation that needs updating. This ensures documentation stays in sync with code.

## Arguments

Optional:

- Feature ID (e.g., `F011`) - Scope analysis to a specific feature
- If omitted, analyze all uncommitted changes

## Execution Steps

1. **Get list of changed files**:
   - Run `git status` to see uncommitted changes
   - Run `git diff --name-only HEAD~1` for recent commits
   - Or analyze files related to provided feature ID

2. **Categorize changes by type**:
   - Schema changes: `packages/db/`, migrations
   - REST API: `*/routes/*.ts`, `*/src/routes/`
   - WebSocket: `*/websocket/`, `*/ws/`, event handlers
   - Services: `*/services/*.ts`
   - Frontend components: `apps/web/src/components/`
   - Frontend stores: `apps/web/src/stores/`
   - Types: `packages/types/`
   - Observability: files that add `getLogger(`, `registerCounter(`, `registerGauge(`, `registerHistogram(`, or touch `apps/gateway/src/platform/logger.ts` / `metrics.ts`

3. **Map categories to documentation**:

| Change Category              | Documentation to Update                                                                  |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| Schema/migrations            | Relevant file in `docs/architecture/data-model/` (see index)                             |
| REST routes                  | Relevant file in `docs/architecture/components/` (see index)                             |
| WebSocket events             | `docs/architecture/components/gateway.md`                                                |
| Service internals            | `docs/concepts/*.md` (if new pattern)                                                    |
| Frontend stores              | `docs/concepts/zustand-stores.md` (if new pattern)                                       |
| New external service         | `docs/architecture/INTEGRATIONS.md`                                                      |
| New package/module           | `docs/architecture/DEPENDENCIES.md`, consider ADR                                        |
| Feature completion           | `docs/features/fXXX-*.md`, `BACKLOG.md`                                                  |
| Any significant change       | `WHATS_NEW.md`                                                                           |
| Gateway conventions          | `apps/gateway/CLAUDE.md` (if new patterns/middleware)                                    |
| Frontend conventions         | `apps/web/CLAUDE.md` (if new design rules/patterns)                                      |
| DB/migration changes         | `packages/db/CLAUDE.md` (if convention changes)                                          |
| New metrics / important logs | `docs/concepts/observability.md` (metrics reference table + "important logs to monitor") |
| New logger categories        | `docs/concepts/logging.md` (pre-built logger list)                                       |

4. **Generate checklist output**:

```markdown
## Documentation Update Checklist

Based on changes: [scope description]

### Required Updates

- [ ] **docs/features/fXXX-\*.md**
  - Update status: `Ready` -> `Done`
  - Check acceptance criteria boxes
  - Add Implementation Notes if behavior differs from spec

- [ ] **docs/architecture/components/[service].md** (pick relevant service file from [index](docs/architecture/COMPONENTS.md))
      Changes detected: `apps/gateway/src/modules/messages/routes.ts`
  - [ ] Add thread REST endpoints to relevant service file
  - [ ] Add thread WebSocket events to `components/gateway.md`

- [ ] **docs/architecture/data-model/[domain].md** (pick relevant domain file from [index](docs/architecture/DATA_MODEL.md))
      Changes detected: `packages/db/migrations/0011_threads.ts`
  - [ ] Add threads table schema to relevant domain file
  - [ ] Update relationships diagram if needed

- [ ] **BACKLOG.md** (use `pnpm backlog` CLI)
  - [ ] `pnpm backlog status FXXX done`
  - [ ] `pnpm backlog check FXXX <N>` for each acceptance criterion

### Recommended Updates

- [ ] **docs/concepts/[concept].md**
      Changes detected: `apps/web/src/stores/threads.ts`
  - Consider documenting [pattern] if reusable

- [ ] **WHATS_NEW.md**
      New feature completed - add entry with:
  - What changed
  - Impact on system
  - Files affected

### No Updates Needed

These docs were checked but don't require changes:

- docs/adr/\* - No architectural decisions changed
- docs/architecture/INTEGRATIONS.md - No external service changes

### Quick Actions

1. Copy this checklist to your plan's Documentation Updates section
2. Work through Required updates first
3. Consider Recommended updates based on significance
4. After updating, run `/docs-validate` to verify links
```

5. **Token efficiency**: Output should be ~250-400 tokens. Focus on actionable items.

## Change Detection Patterns

Look for these indicators:

| File Pattern                               | Indicates                                                                      |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| `*.migration.ts`, `migrations/*`           | Schema change                                                                  |
| `routes/*.ts` with HTTP methods            | REST endpoint                                                                  |
| `ws/*.ts`, `websocket/*.ts`                | WebSocket events                                                               |
| `stores/*.ts` with create/export           | Frontend state                                                                 |
| `services/*.ts` with new exports           | Service changes                                                                |
| `package.json` with new deps               | May need ADR                                                                   |
| New `getLogger(` call                      | Check logger category is registered in `docs/concepts/logging.md`              |
| New `registerCounter/Gauge/Histogram` call | New metric — must be added to `docs/concepts/observability.md` reference table |
| New `log.error/warn` on a critical path    | Candidate for "important logs to monitor" list in `observability.md`           |

## Notes

- Run this BEFORE committing to ensure docs are updated
- If many docs need updates, the change may be under-documented in the plan
- For large features, documentation updates should happen incrementally during implementation
