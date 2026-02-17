# Bot Framework Service (F024a)

Webhook-based bot framework for external bot integrations.

## Overview

The Bot Framework enables external bots (running on their own servers) to receive messages from Commune and respond. Bots register a webhook URL; Commune pushes message events to it and posts the bot's response back into chat.

Key design: **No LLM connectors in Commune** -- the bot handles its own logic/AI externally.

## Quick Start

```bash
cd services/bots
pnpm install
pnpm dev    # Starts on :3004
```

## Architecture

```
User sends "@botname hello"
    │
    v
Chat Service: creates message, resolves @botname to bot's userId,
              stores in mentionsUserIds, publishes to Redis
    │
    ├──> Gateway: broadcasts to WebSocket clients
    │
    └──> Bots Service (trigger-service):
         detects bot userId in mentionsUserIds
              │
              v
         webhook-service POSTs to bot's webhookUrl
              │
              v
         External bot processes, returns { "content": "..." }
              │
              v
         Bots Service calls Chat Service
         POST /messages (authorId = bot's userId)
              │
              v
         Chat Service inserts + publishes to Redis
              │
              v
         Gateway broadcasts bot's reply to all clients
```

## API Endpoints

| Method | Path                     | Description        |
| ------ | ------------------------ | ------------------ |
| POST   | /servers/:serverId/bots  | Create bot         |
| GET    | /servers/:serverId/bots  | List server bots   |
| GET    | /bots/:botId             | Get bot details    |
| PATCH  | /bots/:botId             | Update bot config  |
| DELETE | /bots/:botId             | Delete bot         |
| GET    | /bots/:botId/invocations | Get invocation log |

## Directory Structure

```
services/bots/
├── MODULE.md           # This file
├── package.json
├── src/
│   ├── index.ts        # Entry point, mounts routes, starts trigger service
│   ├── lib/
│   │   ├── chat-client.ts   # HTTP client to Chat Service
│   │   └── pubsub.ts        # Redis subscriber for message events
│   ├── routes/
│   │   └── bot-routes.ts    # CRUD HTTP routes
│   └── services/
│       ├── bot-service.ts      # Bot CRUD operations
│       ├── trigger-service.ts  # Redis listener + trigger detection
│       └── webhook-service.ts  # Webhook dispatch + response posting
└── tests/
```

## Webhook Protocol

**Request** (Bots Service -> External Bot):

```
POST {webhookUrl}
Content-Type: application/json
X-Commune-Bot-Id: {botId}
X-Commune-Signature: {HMAC-SHA256(body, webhookSecret)}
```

**Payload**:

```json
{
  "type": "message",
  "bot": { "id": "uuid", "userId": "uuid", "username": "botname" },
  "message": {
    "id": "uuid",
    "channelId": "uuid",
    "serverId": "uuid",
    "content": "@botname hello",
    "author": { "id": "uuid", "username": "john", "displayName": "John" },
    "mentionsUserIds": ["bot-user-uuid"],
    "createdAt": "2026-02-05T12:00:00Z"
  },
  "trigger": "mention"
}
```

**Response** (External Bot -> Bots Service):

```json
{ "content": "Hello! How can I help?" }
```

Return `{ "content": null }` or HTTP 204 to skip responding.

## Bot Identity

Bots get real entries in the `users` table with `isBot: true`. This means:

- Bots can be @mentioned naturally (existing mention extraction handles it)
- Bot messages have a real author (existing message rendering works)
- Bot user is added as a server member with the default role

## Trigger Types

| Trigger   | How it works                                                   |
| --------- | -------------------------------------------------------------- |
| `mention` | Bot's userId appears in `message.mentionsUserIds`              |
| `keyword` | Word-boundary regex match against `config.triggers.keywords[]` |

## Loop Prevention

The trigger service maintains an in-memory `botUserIds` set. Any `message:new` event where `author.id` is in this set is skipped.

## Environment Variables

```bash
PORT=3004
DATABASE_URL=postgres://commune:commune@localhost:5433/commune
REDIS_URL=redis://localhost:6379
CHAT_SERVICE_URL=http://localhost:3001
```

## Related Docs

- [Bot API Endpoints](../../docs/architecture/components/bots.md)
- [Bot Data Model](../../docs/architecture/data-model/bots-agents.md)
- [Backlog](../../BACKLOG.md) - F024a
