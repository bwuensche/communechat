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

## Task Workflow

### Starting a Task

1. Check [LEARNINGS.md](LEARNINGS.md) - avoid known pitfalls
2. **Read relevant docs** before coding:
   - Feature spec: `docs/features/fXXX-*.md` for the feature you're implementing
   - Architecture: `docs/architecture/` if touching system boundaries
   - Existing ADRs: `docs/adr/` if making architectural decisions
3. Check [BACKLOG.md](BACKLOG.md) - pick a "📋 Ready" feature
4. **Update BACKLOG.md**: change status to `🚧 In Progress`
5. Run `pnpm test:watch` while working

### Completing a Task

1. Ensure `pnpm test` and `pnpm lint` pass
2. **Update BACKLOG.md**:
   - Change status to `✅ Done`
   - Check off acceptance criteria `[x]`
   - Add summary to "Completed Features" if major feature
3. **Update documentation** if needed:
   - Update `docs/architecture/*.md` if you changed APIs, data models, or integrations
   - Update `docs/features/fXXX-*.md` if implementation differs from spec
   - Create ADR if you made a significant architectural decision (see rules below)
   - Add concept doc to `docs/concepts/` for complex patterns worth documenting
4. **Commit**: `git commit -m "feat: implement FXXX: Feature Name"`
5. Add to [LEARNINGS.md](LEARNINGS.md) if you solved a non-obvious bug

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

### Documentation Update Checklist
| If you changed... | Update... |
|-------------------|-----------|
| REST/WebSocket APIs | `docs/architecture/COMPONENTS.md` |
| Database schema | `docs/architecture/DATA_MODEL.md` |
| External integrations | `docs/architecture/INTEGRATIONS.md` |
| Module dependencies | `docs/architecture/DEPENDENCIES.md` |
| Feature behavior | `docs/features/fXXX-*.md` |

## Quick Navigation

| Need | Location |
|------|----------|
| **Pick work** | [BACKLOG.md](BACKLOG.md) |
| **Avoid past mistakes** | [LEARNINGS.md](LEARNINGS.md) |
| **System design** | [docs/architecture/OVERVIEW.md](docs/architecture/OVERVIEW.md) |
| **Component APIs** | [docs/architecture/COMPONENTS.md](docs/architecture/COMPONENTS.md) |
| **Data models** | [docs/architecture/DATA_MODEL.md](docs/architecture/DATA_MODEL.md) |
| **Why decisions** | [DECISIONS_QUICK.md](DECISIONS_QUICK.md) |
| **Code style** | [CONVENTIONS.md](CONVENTIONS.md) |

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

| Module | Language | Purpose |
|--------|----------|---------|
| apps/web | TypeScript | React web client |
| apps/gateway | TypeScript | API gateway, WebSocket |
| services/chat | TypeScript | Message handling, channels |
| services/media | Rust | LiveKit integration, voice/screen |
| services/plugins | TypeScript | Plugin sandbox runtime |
| services/bots | TypeScript | Bot framework, LLM connectors |
| packages/design-system | TypeScript/CSS | Design tokens, themes, styles |

## Frontend Development Rules (MANDATORY)

### Design System Usage

All frontend work in `apps/web` MUST follow these rules:

1. **Use the `/frontend-design` skill** before creating any new UI components
2. **Import from `@commune/design-system`** - never hardcode colors, spacing, or typography
3. **Use CSS custom properties** - `var(--color-*)`, `var(--space-*)`, `var(--font-*)`
4. **Reference documentation** - see `packages/design-system/DESIGN_SYSTEM.md`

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

| Pattern | Status | Use Instead |
|---------|--------|-------------|
| Hardcoded colors (`#1cadb3`) | BANNED | `var(--color-primary-500)` |
| Generic fonts (Inter, Arial, Roboto) | BANNED | `var(--font-display)` or `var(--font-body)` |
| Hardcoded spacing (`16px`, `1rem`) | BANNED | `var(--space-4)` |
| Purple gradients on white | BANNED | Follow design system palette |
| System fonts (`-apple-system`) | BANNED | Use designated font families |

### Design System Tokens

| Category | CSS Variable Pattern | Example |
|----------|---------------------|---------|
| Colors | `var(--color-*)` | `var(--color-bg-base)`, `var(--color-text-primary)` |
| Typography | `var(--font-*)`, `var(--text-*)` | `var(--font-display)`, `var(--text-lg)` |
| Spacing | `var(--space-*)` | `var(--space-4)`, `var(--space-8)` |
| Borders | `var(--radius-*)` | `var(--radius-default)`, `var(--radius-lg)` |
| Shadows | `var(--shadow-*)` | `var(--shadow-md)`, `var(--shadow-lg)` |
| Motion | `var(--duration-*)`, `var(--ease-*)` | `var(--duration-fast)`, `var(--ease-smooth)` |
