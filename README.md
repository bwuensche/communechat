# Commune

A modular real-time community platform.

## What is Commune?

Commune is a Discord-like communication platform featuring:

- **Text Chat**: Servers, categories, channels, threads, rich messaging
- **Voice & Video**: Low-latency voice rooms, screen sharing, live streaming
- **Native Agents**: First-class agent identities with token auth and activity

## Quick Start

```bash
# Prerequisites: Docker, Node 20+, pnpm

# Start infrastructure
docker-compose up -d

# Install dependencies
pnpm install

# Run migrations
pnpm db:migrate

# Start development
pnpm dev
```

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Clients                              │
│   Web (React) │ Desktop (Electron) │ Mobile (Future)        │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────┼─────────────────────────────────┐
│                     API Gateway                             │
│              (TypeScript/Bun + Hono)                        │
│         REST API │ WebSocket │ Auth │ Rate Limiting         │
└───────────────────────────┬─────────────────────────────────┘
                            │
          ┌───────────┬─────┴─────┬
          │   Chat    │   Media   │
          │   (TS)    │  (Rust)   │
          └─────┬─────┴─────┬─────┴
                │           │           │
          ┌─────┴───────────┴───────────┴─────────────────┐
          │              Data Layer                       │
          │  PostgreSQL │ Redis │ LiveKit │ S3/MinIO      │
          └───────────────────────────────────────────────┘
```

## Tech Stack

| Component     | Technology                    |
| ------------- | ----------------------------- |
| Web Client    | React, TypeScript, Zustand    |
| API Gateway   | Bun, Hono, TypeScript         |
| Chat Service  | TypeScript, Node.js           |
| Media Service | Rust, LiveKit SDK             |
| Database      | PostgreSQL (Drizzle ORM)      |
| Cache/Pub-Sub | Redis                         |
| WebRTC        | LiveKit                       |
| File Storage  | S3-compatible (MinIO for dev) |

## Project Structure

```
commune/
├── apps/
│   ├── web/          # React web client
│   └── gateway/      # API gateway
├── services/
│   ├── chat/         # Message handling
│   ├── media/        # Voice/video (Rust)
├── packages/
│   ├── types/        # Shared types
│   ├── utils/        # Shared utilities
│   └── db/           # Database client
└── docs/             # Documentation
```

## Development

### Commands

```bash
pnpm dev          # Start all services
pnpm build        # Build all packages
pnpm test         # Run tests
pnpm lint         # Lint code
pnpm typecheck    # Type check
```

### For AI Agents

See [CLAUDE.md](CLAUDE.md) for agent-specific documentation and workflow.

## Documentation

- [QUICKSTART.md](QUICKSTART.md) - Get running in 2 minutes
- [CONVENTIONS.md](CONVENTIONS.md) - Code standards
- [docs/architecture/](docs/architecture/) - System design
- [docs/guides/gitlab-cicd-infrastructure-handoff.md](docs/guides/gitlab-cicd-infrastructure-handoff.md) - GitLab CI/CD and production deployment contract
- [docs/guides/gitlab-cicd-commune-agent-handoff.md](docs/guides/gitlab-cicd-commune-agent-handoff.md) - GitLab CI/CD implementation contract for the Commune app repo
- [docs/features/](docs/features/) - Feature specifications
- [docs/adr/](docs/adr/) - Architecture decisions

## License

MIT
