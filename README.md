# Commune

A modular real-time community platform with plug-and-play extensions.

## What is Commune?

Commune is a Discord-like communication platform featuring:

- **Text Chat**: Servers, categories, channels, threads, rich messaging
- **Voice & Video**: Low-latency voice rooms, screen sharing, live streaming
- **Plugin System**: First-class support for games, apps, and bot integrations
- **Bot Framework**: Native chatbot support with LLM provider connectors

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
│                        Clients                               │
│   Web (React) │ Desktop (Electron) │ Mobile (Future)        │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────────────────────┼─────────────────────────────────┐
│                     API Gateway                              │
│              (TypeScript/Bun + Hono)                        │
│         REST API │ WebSocket │ Auth │ Rate Limiting         │
└───────────────────────────┬─────────────────────────────────┘
                            │
┌───────────┬───────────┬───┴───────┬───────────┐
│   Chat    │   Media   │  Plugins  │   Bots    │
│   (TS)    │  (Rust)   │   (TS)    │   (TS)    │
└─────┬─────┴─────┬─────┴─────┬─────┴─────┬─────┘
      │           │           │           │
┌─────┴───────────┴───────────┴───────────┴─────┐
│              Data Layer                        │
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
│   ├── plugins/      # Plugin runtime
│   └── bots/         # Bot framework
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
- [docs/features/](docs/features/) - Feature specifications
- [docs/adr/](docs/adr/) - Architecture decisions

## License

MIT

INSERT INTO global_admins (user_id, granted_by, reason)
SELECT id, id, 'Initial bootstrap admin'
FROM users
WHERE email = 'your-email@example.com';

docker run --rm -it \
 --network commune_internal \
 -e DATABASE_URL="postgresql://commune:u2cJaFW7QgCNBZqqZxG3MITDo9UamDZ5@postgres:5432/commune" \
 -e ADMIN_USERNAME="main_admin" \
 -e ADMIN_EMAIL="admin@email.com" \
 -e ADMIN_PASSWORD="4$LN8f3OJqrbAHtO7ObrOThw$h0zEiZp4zNhVCFxZSQQabWhHKzUJr2LaYrZ22ldzQ9o" \
 -v $(pwd):/app \
 -w /app \
 oven/bun:1 \
 sh -c "bun install && bun run scripts/create-admin.ts"

WITH new_user AS (
INSERT INTO users (
id,
email,
username,
display_name,
password_hash,
email_verified,
email_verified_manually,
created_at,
updated_at
) VALUES (
gen_random_uuid(),
'admin@email.com',
'main_admin',
'Administrator',
$argon2id$v=19$m=65536,t=3,p=4$LN8f3OJqrbAHtO7ObrOThw$h0zEiZp4zNhVCFxZSQQabWhHKzUJr2LaYrZ22ldzQ9o
true,
true,
NOW(),
NOW()
)
RETURNING id
)
INSERT INTO global_admins (user_id, granted_by, reason, created_at, granted_at)
SELECT id, id, 'Initial bootstrap admin', NOW(), NOW();
