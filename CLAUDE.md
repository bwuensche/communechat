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
pnpm backlog <command>            # Manage BACKLOG.md (reserve, status, show, list, check, add)
pnpm commune-cli <command>        # Agent-friendly CLI (see tools/commune-cli/CLAUDE.md)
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
# Full feature workflow (interview → spec → plan → implement → verify → docs)
/feature "user profile pages"

# Resume or implement an existing feature
/feature F011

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

### Starting a Feature

Use the `/feature` skill for all feature work. It handles the full lifecycle:

```bash
/feature                    # Start new feature (interactive interview)
/feature F011               # Resume or implement existing feature
/feature "user profiles"    # Start new feature with description
```

The skill automates: ID reservation, spec creation, architecture review, parallelized agent implementation, testing, feature review, and documentation updates. See `.claude/skills/feature/SKILL.md` for full details.

<details>
<summary>Manual fallback (if not using /feature)</summary>

0. **Reserve feature ID** from BACKLOG.md's "Next Available Feature ID" section
1. **Create a plan** in `docs/plans/FXXX-feature-name.md` using [docs/plans/TEMPLATE.md](docs/plans/TEMPLATE.md)
2. **Self-review** using the checklist in the template
3. **Update BACKLOG.md**: Change status to `🚧 In Progress`
4. Run `pnpm test:watch` while working
5. **Track progress** in the plan's Execution Log section

</details>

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
4. **Write a downstream handoff** if any REST route, WebSocket event, or shared type in `packages/types/` was added/changed/removed:
   - Create `docs/handoffs/FXXX-downstream.md` (see [docs/CLAUDE.md](docs/CLAUDE.md) for structure)
   - Cover both downstream consumers: **`openclaw-commune/`** (plugin) and **`tools/commune-cli/`** (CLI)
   - A follow-up session (or the same one) picks this up to update the plugin and CLI
5. **Update plan** (if created): Mark as Completed, fill final Execution Log entry
6. **Commit**: `git commit -m "feat: implement FXXX: Feature Name"`
7. Add to [LEARNINGS.md](LEARNINGS.md) if you solved a non-obvious bug

### When to Skip the Plan

You can skip creating a plan for:

- Bug fixes (unless architectural changes needed)
- Documentation-only changes
- Dependency updates
- Test additions for existing code
- Refactoring within a single file

## Documentation Rules

Run `/docs-touched` after implementation to get a full checklist of docs needing updates.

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

## Quick Navigation

| Need                      | Location                                                                                               |
| ------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Recent changes**        | [WHATS_NEW.md](WHATS_NEW.md)                                                                           |
| **Pick work**             | [BACKLOG.md](BACKLOG.md)                                                                               |
| **Avoid past mistakes**   | [LEARNINGS.md](LEARNINGS.md)                                                                           |
| **CI/CD handoff**         | [docs/guides/gitlab-cicd-infrastructure-handoff.md](docs/guides/gitlab-cicd-infrastructure-handoff.md) |
| **OpenClaw plugin setup** | [docs/guides/openclaw-commune-plugin-setup.md](docs/guides/openclaw-commune-plugin-setup.md)           |
| **Downstream handoffs**   | `docs/handoffs/FXXX-downstream.md` (plugin + CLI update contracts — write on API changes)              |
| **System design**         | [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md)                                         |
| **Component APIs**        | [docs/architecture/COMPONENTS.md](docs/architecture/COMPONENTS.md)                                     |
| **Data models**           | [docs/architecture/DATA_MODEL.md](docs/architecture/DATA_MODEL.md)                                     |
| **Code style**            | [CONVENTIONS.md](CONVENTIONS.md)                                                                       |
| **Why decisions**         | [DECISIONS_QUICK.md](DECISIONS_QUICK.md)                                                               |
| **Features**              | `docs/features/fXXX-*.md` (use `/docs-context FXXX`)                                                   |
| **Guides**                | `docs/guides/` (adding services, visual effects, testing)                                              |
| **Patterns**              | `docs/concepts/` (rate limiting, security, file uploads)                                               |

## Architecture Snapshot

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Web App   │────▶│   Gateway   │────▶│  Services   │
│   (React)   │     │ (Bun/Hono)  │     │   (Chat)    │
└─────────────┘     └─────────────┘     └─────────────┘
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
        ┌──────────┐ ┌──────────┐ ┌──────────┐
        │PostgreSQL│ │  Redis   │ │ LiveKit  │
        └──────────┘ └──────────┘ └──────────┘
              ▲            ▲
              │            │
┌─────────────┐     ┌──────────────┐
│  Admin App  │────▶│Admin Gateway │  (VPN-only)
│   (React)   │     │ (Bun/Hono)   │
└─────────────┘     └──────────────┘
```

## Key Patterns

- **API**: REST + WebSocket via Gateway (apps/gateway)
- **State**: Zustand stores in apps/web/src/stores/
- **Types**: Shared types in packages/types/
- **Database**: Drizzle ORM in packages/db/
- **Real-time**: Redis pub/sub for message distribution
- **Media**: LiveKit for voice/video/screen share

## Module Overview

Each module has a `CLAUDE.md` with detailed rules (lazy-loaded when editing files in that directory).

| Module                            | Language       | Purpose                               |
| --------------------------------- | -------------- | ------------------------------------- |
| apps/web                          | TypeScript     | React web client                      |
| apps/gateway                      | TypeScript     | API gateway, WebSocket, voice/LiveKit |
| apps/admin                        | TypeScript     | Admin React client (VPN-only)         |
| apps/admin-gateway                | TypeScript     | Admin API gateway (VPN-only)          |
| packages/db                       | TypeScript     | Drizzle ORM, schema, migrations       |
| packages/types                    | TypeScript     | Shared type definitions               |
| packages/gateway-shared           | TypeScript     | Shared gateway platform utilities     |
| packages/design-system            | TypeScript/CSS | Design tokens, themes, styles         |
| packages/permissions              | TypeScript     | RBAC permission utilities (BigInt)    |
| packages/utils                    | TypeScript     | Shared utilities (Redis, logging)     |
| packages/test-utils               | TypeScript     | Integration test factories & helpers  |
| packages/stylelint-plugin-commune | TypeScript     | Custom Stylelint rules for Commune    |
