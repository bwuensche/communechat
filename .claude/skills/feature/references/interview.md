# Phase 1: Interview & Discovery

**MANDATORY**: Use `AskUserQuestion` for ALL questions to the user — never inline questions as plain text in your response. Batch related questions (up to 4) into a single `AskUserQuestion` call.

For new features only. Conduct a multi-turn interview to gather requirements.

## Round 1 — Core Definition

Use AskUserQuestion or direct conversation to establish:

- **What**: What does this feature do? Describe the user-facing behavior in 2-3 sentences.
- **Why**: What problem does it solve? What's the business/user value?
- **Who**: Who uses this feature? (all users, admins, bot developers, etc.)

## Round 2 — Scoping

Based on Round 1 answers, ask about:

- **Components affected**: Which parts of the system? Suggest based on description:
  - Gateway (apps/gateway) — new API endpoints?
  - Web client (apps/web) — new UI components?
  - Chat service (services/chat) — new business logic?
  - Database (packages/db) — new tables/columns?
  - Types (packages/types) — new shared types?
- **Real-time**: Any new WebSocket events needed?
- **Schema changes**: New tables, columns, or migrations?
- **Size estimate**: Present definitions and ask user to confirm:
  - **S** — Single service, no schema changes, under 5 files
  - **M** — 2-3 services, may have schema changes, 5-15 files
  - **L** — Full stack (DB + backend + WS + frontend), 15+ files
- **Dependencies**: Does this depend on or block other features?

## Round 3 — Constraints (optional)

Only ask if the feature touches security, performance, or has design considerations:

- Security requirements? (auth, permissions, rate limiting)
- Performance requirements? (real-time, large datasets, caching)
- Design preferences? (specific UI patterns, existing components to reuse)

## Discovery Tasks (run during/after interview)

- Search LEARNINGS.md for keywords related to the feature
- Gather architecture context (read relevant docs from `docs/architecture/`)
- Check BACKLOG.md for related features: `pnpm backlog list` or `pnpm backlog show <FXXX>`
- **Reserve feature ID**: Run `pnpm backlog reserve` — it prints the reserved ID and increments the counter atomically
