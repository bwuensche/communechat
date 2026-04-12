# Commune

> A modular real-time community platform with plug-and-play extensions.

## Instant Start

New here? Read [QUICKSTART.md](QUICKSTART.md) (2 min).

## Commands

```bash
pnpm install                      # Install dependencies
pnpm dev                          # Start all services
pnpm test                         # Run tests
pnpm lint                         # Check style
docker-compose up -d              # Start PostgreSQL + Redis + LiveKit
```

## Documentation Commands

Use these slash commands to navigate and maintain documentation:

| Command                | Purpose                      | When to Use                         |
| ---------------------- | ---------------------------- | ----------------------------------- |
| `/docs-index`          | Generate doc map with stats  | Starting a session, finding docs    |
| `/docs-context FXXX`   | Get reading list for feature | Before implementing a feature       |
| `/docs-touched`        | Show docs needing updates    | After completing implementation     |
| `/docs-validate`       | Find broken links, orphans   | Weekly maintenance, before releases |
| `/docs-quality`        | Score doc effectiveness      | Monthly review                      |
| `/feature-review FXXX` | Grade implementation quality | After implementing, before release  |

### Quick Examples

```bash
# Starting work on threads feature
/docs-context F011

# After implementing, check what to update
/docs-touched

# Review implementation quality before release
/feature-review F011

# Weekly: ensure docs are healthy
/docs-validate
```

## Task Workflow

### Before Starting Any Task

1. **Check recent changes**: Read [WHATS_NEW.md](WHATS_NEW.md) entries since your last session
2. **Check learnings**: Search [LEARNINGS.md](LEARNINGS.md) for related issues
3. **Get context**: Run `/docs-context FXXX` for your target feature

### Starting a Feature (requires plan)

For features (FXXX items from BACKLOG), cross-service changes, schema migrations, or any change touching 5+ files:

0. **Reserve feature ID**: If creating a NEW feature:
   - Check BACKLOG.md's "Next Available Feature ID" section
   - Use that number and immediately increment the counter
   - Skip this step if working on an existing feature
1. **Create a plan** in `docs/plans/FXXX-feature-name.md`
   - Use [docs/plans/TEMPLATE.md](docs/plans/TEMPLATE.md)
   - Use frontend-design skill when planning fromtend implementations
   - Document approach, alternatives considered, and implementation steps
   - List test strategy and docs to update
2. **Self-review** using the checklist in the template
3. **Update BACKLOG.md**: Change status to `🚧 In Progress`
4. Run `pnpm test:watch` while working
5. **Track progress** in the plan's Execution Log section

### Starting a Bug Fix (no plan needed)

For bug fixes, doc-only changes, and single-file refactors:

1. Check [LEARNINGS.md](LEARNINGS.md) for similar issues
2. Always strive for good solutions, not wuick fixes
3. Run `pnpm test:watch` while working
4. Document fix in commit message

### Completing a Task

1. Ensure `pnpm test` and `pnpm lint` pass
2. **Run `/docs-touched`** to see what docs need updates
3. **Update documentation**:
   - Update `docs/features/fXXX-*.md` status and implementation notes
   - Update `docs/architecture/*.md` if APIs, schema, or integrations changed
   - Update `BACKLOG.md` status and check acceptance criteria
   - Add entry to [WHATS_NEW.md](WHATS_NEW.md) for significant changes
   - Create ADR if architectural decision made (see rules below)
4. **Update plan** (if created): Mark as Completed, fill final Execution Log entry
5. **Commit**: `git commit -m "feat: implement FXXX: Feature Name"`
6. Add to [LEARNINGS.md](LEARNINGS.md) if you solved a non-obvious bug

### When to Skip the Plan

You can skip creating a plan for:

- Bug fixes (unless architectural changes needed)
- Documentation-only changes
- Dependency updates
- Test additions for existing code
- Refactoring within a single file

## Documentation Rules

### When to Create an ADR

Create `docs/adr/XXX-title.md` (use TEMPLATE.md) when you:

- Add a new external dependency or service
- Change the module structure or add new packages
- Choose between multiple valid technical approaches with trade-offs
- Deviate from an existing pattern for good reasons

### When to Create a Concept Doc

Create `docs/concepts/concept-name.md` (use TEMPLATE.md) when you:

- Implement a complex pattern that will be reused
- Build something that requires understanding beyond reading the code
- Create abstractions that other features will depend on

### Documentation Update Triggers

**Automatic (always update)**:

| If you changed...            | Update these docs                                |
| ---------------------------- | ------------------------------------------------ |
| Database schema (migrations) | Relevant file in `docs/architecture/data-model/` |
| REST API endpoints           | Relevant file in `docs/architecture/components/` |
| WebSocket events             | `docs/architecture/components/gateway.md`        |
| External service integration | `docs/architecture/INTEGRATIONS.md`              |
| Feature implementation       | `docs/features/fXXX-*.md`, `BACKLOG.md`          |
| Significant change (any)     | `WHATS_NEW.md`                                   |

**Conditional (update if significant)**:

| If you changed... | Consider updating...                                 |
| ----------------- | ---------------------------------------------------- |
| Service internals | `docs/concepts/*.md` (if pattern is reusable)        |
| Error handling    | `docs/concepts/result-types.md` (if new error types) |
| Frontend stores   | `docs/concepts/zustand-stores.md` (if new pattern)   |
| Dependencies      | `docs/architecture/DEPENDENCIES.md`                  |
| Module structure  | Create new ADR                                       |

**Cross-reference requirements**:

| When updating...        | Also check...                        |
| ----------------------- | ------------------------------------ |
| `data-model/*.md`       | Feature spec with data changes       |
| `components/*.md`       | Feature spec with interface contract |
| Feature spec (complete) | `BACKLOG.md`, `WHATS_NEW.md`         |

## Quick Navigation

| Need                    | Location                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| **Recent changes**      | [WHATS_NEW.md](WHATS_NEW.md)                                                                           |
| **Pick work**           | [BACKLOG.md](BACKLOG.md)                                                                               |
| **Plan templates**      | [docs/plans/TEMPLATE.md](docs/plans/TEMPLATE.md)                                                       |
| **Hook automation**     | `.claude/settings.json` (configure via `/update-config`)                                               |
| **Avoid past mistakes** | [LEARNINGS.md](LEARNINGS.md)                                                                           |
| **CI/CD handoff**       | [docs/guides/gitlab-cicd-infrastructure-handoff.md](docs/guides/gitlab-cicd-infrastructure-handoff.md) |
| **Future ideas**        | [BACKLOG.md](BACKLOG.md) (see Backlog / Future section)                                                |
| **System design**       | [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md)                                         |
| **Component APIs**      | [docs/architecture/COMPONENTS.md](docs/architecture/COMPONENTS.md) (index → per-service files)         |
| **Data models**         | [docs/architecture/DATA_MODEL.md](docs/architecture/DATA_MODEL.md) (index → per-domain files)          |
| **Why decisions**       | [DECISIONS_QUICK.md](DECISIONS_QUICK.md)                                                               |
| **Code style**          | [CONVENTIONS.md](CONVENTIONS.md)                                                                       |
| **Features**            |                                                                                                        |
| Threads & Replies       | [docs/features/f011-threads-replies.md](docs/features/f011-threads-replies.md)                         |
| Reactions & Emoji       | [docs/features/f012-reactions-emoji.md](docs/features/f012-reactions-emoji.md)                         |
| Direct Messages         | [docs/features/f013-direct-messages.md](docs/features/f013-direct-messages.md)                         |
| Link Previews           | [docs/features/f015-link-previews.md](docs/features/f015-link-previews.md)                             |
| **Guides**              |                                                                                                        |
| Add new service         | [docs/guides/adding-a-service.md](docs/guides/adding-a-service.md)                                     |
| Add visual effects      | [docs/guides/adding-visual-effects.md](docs/guides/adding-visual-effects.md)                           |
| Integration testing     | [docs/guides/integration-testing.md](docs/guides/integration-testing.md)                               |
| API documentation tool  | [docs/guides/api-tool.md](docs/guides/api-tool.md)                                                     |
| **Patterns**            |                                                                                                        |
| Rate limiting           | [docs/concepts/rate-limiting.md](docs/concepts/rate-limiting.md)                                       |
| Security headers        | [docs/concepts/security-middleware.md](docs/concepts/security-middleware.md)                           |
| File uploads            | [docs/concepts/file-upload-flow.md](docs/concepts/file-upload-flow.md)                                 |

## Architecture Snapshot

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Web App   │────▶│   Gateway   │────▶│  Services   │
│   (React)   │     │ (Bun/Hono)  │     │(Chat/Media) │
└─────────────┘     └─────────────┘     └─────────────┘
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
        ┌──────────┐ ┌──────────┐ ┌──────────┐
        │PostgreSQL│ │  Redis   │ │ LiveKit  │
        └──────────┘ └──────────┘ └──────────┘
```

## Key Patterns

- **API**: REST + WebSocket via Gateway (apps/gateway)
- **State**: Zustand stores in apps/web/src/stores/
- **Types**: Shared types in packages/types/
- **Database**: Drizzle ORM in packages/db/
- **Real-time**: Redis pub/sub for message distribution
- **Media**: LiveKit for voice/video/screen share

## Module Overview

| Module                 | Language       | Purpose                           |
| ---------------------- | -------------- | --------------------------------- |
| apps/web               | TypeScript     | React web client                  |
| apps/gateway           | TypeScript     | API gateway, WebSocket            |
| services/chat          | TypeScript     | Message handling, channels        |
| services/media         | Rust           | LiveKit integration, voice/screen |
| packages/design-system | TypeScript/CSS | Design tokens, themes, styles     |

## Frontend Development Rules (MANDATORY)

### Design System Usage

All frontend work in `apps/web` MUST follow these rules:

1. **Use the `/frontend-design` skill** before creating any new UI components
2. **Import from `@commune/design-system`** - never hardcode colors, spacing, or typography
3. **Use CSS custom properties** - `var(--color-*)`, `var(--space-*)`, `var(--font-*)`
4. **Reference documentation** - see [Design System Docs](packages/design-system/DESIGN_SYSTEM.md)

### Required Imports

```typescript
// At app entry point
import '@commune/design-system/css/tokens.css';
import '@commune/design-system/css/reset.css';
import '@commune/design-system/css/base.css';

// In components - use CSS variables
style={{ color: 'var(--color-text-primary)' }}
style={{ padding: 'var(--space-4)' }}
style={{ fontFamily: 'var(--font-body)' }}
```

### Forbidden Patterns

| Pattern                              | Status | Use Instead                                 |
| ------------------------------------ | ------ | ------------------------------------------- |
| Hardcoded colors (`#1cadb3`)         | BANNED | `var(--color-primary-500)`                  |
| Generic fonts (Inter, Arial, Roboto) | BANNED | `var(--font-display)` or `var(--font-body)` |
| Hardcoded spacing (`16px`, `1rem`)   | BANNED | `var(--space-4)`                            |
| Purple gradients on white            | BANNED | Follow design system palette                |
| System fonts (`-apple-system`)       | BANNED | Use designated font families                |

### Design System Tokens

| Category   | CSS Variable Pattern                 | Example                                             |
| ---------- | ------------------------------------ | --------------------------------------------------- |
| Colors     | `var(--color-*)`                     | `var(--color-bg-base)`, `var(--color-text-primary)` |
| Typography | `var(--font-*)`, `var(--text-*)`     | `var(--font-display)`, `var(--text-lg)`             |
| Spacing    | `var(--space-*)`                     | `var(--space-4)`, `var(--space-8)`                  |
| Borders    | `var(--radius-*)`                    | `var(--radius-default)`, `var(--radius-lg)`         |
| Shadows    | `var(--shadow-*)`                    | `var(--shadow-md)`, `var(--shadow-lg)`              |
| Motion     | `var(--duration-*)`, `var(--ease-*)` | `var(--duration-fast)`, `var(--ease-smooth)`        |
