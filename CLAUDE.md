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

## Before Every Task

1. Check [LEARNINGS.md](LEARNINGS.md) - avoid known pitfalls
2. Check [BACKLOG.md](BACKLOG.md) - understand context and dependencies
3. Run tests in watch mode while working

## Current Status

| Status | Features |
|--------|----------|
| 📋 Ready | F001 Auth, F002 Servers, F003 Channels, F004 Messaging |
| ⏸️ Blocked | F005 Roles (needs F002), F006 Voice (needs F002, F005) |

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
