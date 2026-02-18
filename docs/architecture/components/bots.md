# Bot Framework (services/bots) {#bots} -- F024a

Webhook-based bot framework. External bots register a webhook URL and receive message events via HTTP POST.

### Gateway API (auth required, server membership required)

```typescript
// Bot CRUD (all server-scoped routes require server membership — 403 if not member)
POST   /api/v1/servers/:serverId/bots
  body: { name: string; webhookUrl: string; description?: string; config?: BotConfig }
  → Bot

GET    /api/v1/servers/:serverId/bots
  → BotPublic[]

GET    /api/v1/bots/:botId
  → Bot

PATCH  /api/v1/bots/:botId
  body: { name?: string; webhookUrl?: string; enabled?: boolean; config?: BotConfig }
  → Bot

DELETE /api/v1/bots/:botId
  → { ok: true }

GET    /api/v1/bots/:botId/invocations
  → BotInvocation[]
```

### Internal API (Bots Service on :3004)

Same routes without `/api/v1` prefix. Gateway proxies with userId from auth.

### Webhook Protocol

```typescript
// POST to bot's webhookUrl
// Headers: X-Commune-Bot-Id, X-Commune-Signature (HMAC-SHA256)
interface BotWebhookPayload {
  type: "message";
  bot: { id: string; userId: string; username: string };
  message: {
    id: string;
    channelId: string;
    serverId: string;
    content: string;
    author: { id: string; username: string; displayName: string | null };
    mentionsUserIds?: string[];
    createdAt: string;
  };
  trigger: "mention" | "keyword";
}

// Bot response
interface BotWebhookResponse {
  content: string | null; // null or HTTP 204 = no response
}
```

### Trigger Types

| Trigger   | Detection                                                 |
| --------- | --------------------------------------------------------- |
| `mention` | Bot's userId in `message.mentionsUserIds`                 |
| `keyword` | Word-boundary regex match on `config.triggers.keywords[]` |
