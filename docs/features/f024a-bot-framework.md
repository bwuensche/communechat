# F024a: MVP Bot Framework (Webhook-Based)

**Status**: ✅ Done | **Size**: M | **Dependencies**: F021a

## Summary

Webhook-based bot framework that allows external bots to receive messages from Commune and respond. Bots register a webhook URL; Commune pushes message events to it and posts the bot's response back into chat.

## Architecture

External bots run on their own servers (e.g., localhost:8080). No LLM connectors in Commune itself -- the bot handles its own logic/AI.

Flow:

1. User sends `@botname hello`
2. Chat Service resolves mention, stores `mentionsUserIds`, publishes to Redis
3. Bots Service (trigger-service) detects bot userId in mentionsUserIds
4. Webhook-service POSTs payload to bot's webhookUrl with HMAC-SHA256 signature
5. External bot returns `{ "content": "Hi there!" }`
6. Bots Service posts response via Chat Service REST API (authorId = bot's userId)
7. Chat Service publishes to Redis, Gateway broadcasts to all clients

## Key Design Decisions

- **Bot identity**: Bots get real user accounts with `isBot: true` -- enables @mention, message authoring, and permission checks
- **Trigger detection in Bots Service**: Subscribes to Redis directly, keeps bot logic isolated from Gateway
- **Bot posts via Chat Service**: Calls POST /messages, which handles Redis publishing automatically
- **Loop prevention**: In-memory set of bot user IDs; skips messages authored by bots

## Database Tables

- `users.is_bot` (boolean) - Flag to identify bot user accounts
- `bots` - Bot configuration, webhook URL, server association
- `bot_invocations` - Webhook call log for debugging

## API Endpoints

| Method | Path                              | Description    |
| ------ | --------------------------------- | -------------- |
| POST   | `/api/v1/servers/:serverId/bots`  | Create bot     |
| GET    | `/api/v1/servers/:serverId/bots`  | List bots      |
| GET    | `/api/v1/bots/:botId`             | Get bot        |
| PATCH  | `/api/v1/bots/:botId`             | Update bot     |
| DELETE | `/api/v1/bots/:botId`             | Delete bot     |
| GET    | `/api/v1/bots/:botId/invocations` | Invocation log |

## Implementation Notes

- Migration: `0017_add_bots.sql`
- Webhook timeout: 10 seconds
- Signature: HMAC-SHA256 of JSON body using bot's `webhookSecret`
- Triggers: mention (userId in mentionsUserIds) and keyword (word-boundary regex)

## Related

- [BACKLOG.md](../../BACKLOG.md) - F024a-e
- [Bot API](../architecture/components/bots.md) - API reference
- [Bot Data Model](../architecture/data-model/bots-agents.md) - Table schemas
- [services/bots/MODULE.md](../../services/bots/MODULE.md) - Service docs
