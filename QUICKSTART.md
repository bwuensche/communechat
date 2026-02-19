# Quickstart for AI Agents

**Read time**: 2 minutes. Everything you need to start contributing.

## 1. What This Is

**Commune**: A real-time community platform (Discord-like) with text chat, voice rooms, screen share, and a plug-and-play extension system.

**Tech Stack**: TypeScript + Rust + PostgreSQL + Redis + LiveKit

## 2. Get Running

```bash
# One-time setup
docker-compose up -d              # Start PostgreSQL, Redis, LiveKit, MinIO
bash tools/scripts/setup-minio.sh # Create S3 buckets
pnpm install                      # Install dependencies
pnpm db:migrate                   # Run migrations
pnpm db:admin                     # Create admin user (admin/admin)

# Verify it works
pnpm test

# Start developing
pnpm dev                          # Starts all services in watch mode
```

## 3. Make a Change

```bash
# Before coding
pnpm test:watch                   # Keep tests running

# After coding
pnpm lint                         # Must pass
pnpm test                         # Must pass
```

## 4. Where Things Are

```
packages/
├── types/      → Shared type definitions
├── utils/      → Shared utilities
└── db/         → Database client & migrations

apps/
├── web/        → React frontend
└── gateway/    → API gateway + WebSocket

services/
├── chat/       → Message handling
├── media/      → Voice/screen (Rust)
├── plugins/    → Plugin runtime
└── bots/       → Bot framework
```

## 5. Before You Commit

- [ ] Tests pass (`pnpm test`)
- [ ] Lint passes (`pnpm lint`)
- [ ] Update BACKLOG.md status if feature-related
- [ ] Add to LEARNINGS.md if you solved a tricky bug

## 6. Key Files to Know

| When You Need           | Read This                                                          |
| ----------------------- | ------------------------------------------------------------------ |
| Current priorities      | [BACKLOG.md](BACKLOG.md)                                           |
| Past mistakes           | [LEARNINGS.md](LEARNINGS.md)                                       |
| How components connect  | [docs/architecture/COMPONENTS.md](docs/architecture/COMPONENTS.md) |
| Why decisions were made | [DECISIONS_QUICK.md](DECISIONS_QUICK.md)                           |
| Coding standards        | [CONVENTIONS.md](CONVENTIONS.md)                                   |
