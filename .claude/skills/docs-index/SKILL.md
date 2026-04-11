---
name: docs-index
description: Generate a navigable documentation map showing all docs, their relationships, statistics, and freshness indicators. Use when starting a session, finding docs, or getting an overview of project documentation.
---

Generate a comprehensive documentation index for the Commune project. This helps agents quickly understand what documentation exists and how to navigate it.

## Execution Steps

1. **Scan documentation directories**:
   - `docs/architecture/` - System architecture docs
   - `docs/adr/` - Architecture Decision Records
   - `docs/features/` - Feature specifications
   - `docs/concepts/` - Implementation patterns
   - `docs/plans/` - Active implementation plans
   - `docs/guides/` - How-to guides (adding services, testing, visual effects)
   - `docs/research/` - Research notes
   - `docs/reviews/` - Feature review reports
   - Root level: `CLAUDE.md`, `BACKLOG.md`, `LEARNINGS.md`, `WHATS_NEW.md`, etc.
   - Module-level: `apps/*/CLAUDE.md`, `packages/*/CLAUDE.md` - Per-module rules (lazy-loaded)

2. **For each file, extract**:
   - Title (from first H1 or filename)
   - Status (if present in frontmatter or content)
   - Approximate size (small/medium/large based on line count)
   - Key purpose (from first paragraph or section)

3. **Build output in this format**:

```markdown
## Documentation Index

Generated: [date]

### Quick Stats

- Total docs: [count]
- Features: [X complete, Y draft]
- ADRs: [count] (all accepted/proposed)
- Concepts: [count]
- Active plans: [count]

### By Category

**Architecture** ([count] files)

- [OVERVIEW.md](docs/architecture/OVERVIEW.md) - System architecture (~[lines] lines)
- [COMPONENTS.md](docs/architecture/COMPONENTS.md) - Component index → 10 per-service files in `components/`
  - gateway.md, chat-service.md, media-service.md, web.md, plugins.md, agent-apis.md, bomberman.md, settlers.md, shared-types.md
- [DATA_MODEL.md](docs/architecture/DATA_MODEL.md) - Data model index → 9 per-domain files in `data-model/`
  - core.md, messaging.md, dm.md, admin.md, plugins.md, agents.md, games.md, redis.md, permissions.md
- [INTEGRATIONS.md](docs/architecture/INTEGRATIONS.md) - External services
- [DEPENDENCIES.md](docs/architecture/DEPENDENCIES.md) - Module dependencies

**Features** ([count] files)
| ID | Name | Status | Size |
|----|------|--------|------|
| F001 | User Authentication | Done | M |
| F002 | Server Management | Done | M |
| ... | | | |

**ADRs** ([count] files)
| ID | Title | Status |
|----|-------|--------|
| 001 | Monorepo Structure | Accepted |
| ... | | |

**Concepts** ([count] files)

- [result-types.md](docs/concepts/result-types.md) - Error handling pattern
- [service-layer.md](docs/concepts/service-layer.md) - Service abstraction
- ...

**Active Plans**
| Feature | Status | Created |
|---------|--------|---------|
| [plan name] | [status] | [date] |

### Dependency Graph

[Show feature dependency tree from BACKLOG.md]

### Stale Docs (>30 days since feature completion)

- [List any docs that may need updates]
```

4. **Token efficiency**: Output should be ~400-600 tokens. Summarize rather than list every detail.

## Notes

- This command gives a high-level overview for orientation
- For specific feature context, use `/docs-context FXXX` instead
- For checking doc health, use `/docs-validate`
