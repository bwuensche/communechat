# Chat Service

Message handling, channel management, and search for Commune.

## Overview

The Chat Service handles all text communication:

- Message CRUD operations
- Channel and category management
- Full-text search
- Message indexing

## Quick Start

```bash
cd services/chat
pnpm install
pnpm dev    # Starts on :3001
```

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Gateway   │────▶│    Chat     │────▶│ PostgreSQL  │
│             │HTTP │   Service   │     │             │
└─────────────┘     └──────┬──────┘     └─────────────┘
                           │
                           │ Pub/Sub
                           ▼
                    ┌─────────────┐
                    │    Redis    │
                    └─────────────┘
```

## API Endpoints

| Method | Path          | Description              |
| ------ | ------------- | ------------------------ |
| POST   | /messages     | Create message           |
| GET    | /messages     | Get messages (paginated) |
| PATCH  | /messages/:id | Update message           |
| DELETE | /messages/:id | Delete message           |
| GET    | /search       | Search messages          |

See [Chat Service API](../../docs/architecture/components/chat-service.md) for full API.

## Directory Structure

```
services/chat/
├── MODULE.md           # This file
├── package.json
├── src/
│   ├── index.ts        # Entry point
│   ├── handlers/       # Request handlers
│   │   ├── messages.ts
│   │   └── search.ts
│   ├── channels/       # Channel logic
│   │   └── pubsub.ts
│   └── search/         # Search indexing
│       └── indexer.ts
└── tests/
    ├── messages.test.ts
    └── search.test.ts
```

## Key Patterns

### Message Creation

```typescript
// 1. Validate input
// 2. Check permissions (from Gateway)
// 3. Insert to PostgreSQL
// 4. Publish to Redis
// 5. Return created message
```

### Event Publishing

```typescript
// Publish to: server:{serverId}:messages
await redis.publish(
  `server:${serverId}:messages`,
  JSON.stringify({ type: "message:new", message }),
);
```

## Environment Variables

```bash
PORT=3001
DATABASE_URL=postgres://commune:commune@localhost:5433/commune
REDIS_URL=redis://localhost:6379
```

## Related Docs

- [Messaging Data Model](../../docs/architecture/data-model/messaging.md)
- [F004: Real-time Messaging](../../docs/features/f004-realtime-messaging.md)
