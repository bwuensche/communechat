# Chat Service (services/chat) {#chat}

Handles all text communication: messages, channels, categories, and search.
Gateway proxies all chat-related requests to this service via HTTP.

### Internal API

```typescript
// Called by Gateway via HTTP client (apps/gateway/src/lib/chat-client.ts)
// No auth - Gateway already authenticated the request

// Messages
POST   /messages
  body: { channelId: string; authorId: string; content: string; fileIds?: string[]; nonce?: string }
  → Message

GET    /messages/:messageId
  query: { userId: string }
  → Message

GET    /messages/channel/:channelId
  query: { userId: string; limit?: number; before?: string; after?: string; authorId?: string; around?: string }
  → { messages: Message[]; cursor?: string; hasPrevious?: boolean }
  // authorId: filter messages by author UUID (F046)
  // around: fetch messages centered on a target message ID, mutually exclusive with before/after (F046)

PATCH  /messages/:messageId
  body: { userId: string; content: string }
  → Message

DELETE /messages/:messageId
  body: { userId: string }
  → { success: boolean }

// Channels
GET    /channels/server/:serverId
  query: { userId: string }
  → Channel[]

GET    /channels/:channelId
  query: { userId: string }
  → Channel

GET    /channels/:channelId/info
  → { id: string; serverId: string } (no auth, for pub/sub)

POST   /channels
  body: { serverId: string; userId: string; name: string; type: string; categoryId?: string }
  → Channel

PATCH  /channels/:channelId
  body: { userId: string; name?: string; topic?: string; categoryId?: string }
  → Channel

DELETE /channels/:channelId
  body: { userId: string }
  → { success: boolean }

// Categories
POST   /channels/categories
  body: { serverId: string; userId: string; name: string }
  → Category

PATCH  /channels/categories/:categoryId
  body: { userId: string; name?: string; position?: number }
  → Category

DELETE /channels/categories/:categoryId
  body: { userId: string }
  → { success: boolean }

// Search
GET    /search
  query: { userId: string; serverId: string; q: string; channelId?: string; authorId?: string; before?: string; after?: string; hasFile?: boolean; hasLink?: boolean; limit?: number; offset?: number }
  → { total: number; results: SearchResult[] }
```

### Permission Model

All service operations use **channel-level** permission checks via `checkChannelPermission(userId, channelId, permission, errorMsg)` from `lib/permissions.ts`. This respects channel permission overrides (allow/deny per role). The `ADMINISTRATOR` permission bypasses all channel overrides.

| Operation                                     | Permission Required                              |
| --------------------------------------------- | ------------------------------------------------ |
| Send message / create thread / reply          | `SEND_MESSAGES`                                  |
| Attach files                                  | `ATTACH_FILES`                                   |
| View messages / threads / pins / read state   | `VIEW_CHANNELS`                                  |
| Delete messages / archive threads / pin/unpin | `MANAGE_MESSAGES`                                |
| Add reactions                                 | `ADD_REACTIONS`                                  |
| Mention @everyone                             | `MENTION_EVERYONE` (silently stripped if denied) |
| Set agent status                              | Server membership (`checkMembership`)            |

### Events Published (Redis)

```typescript
// Channel: server:{serverId}:messages
type MessageEvent =
  | { type: "message:new"; message: Message; streaming?: boolean }
  | { type: "message:updated"; message: Message }
  | { type: "message:deleted"; messageId: string; channelId: string }
  | {
      type: "message:streaming:update";
      channelId: string;
      messageId: string;
      content: string;
    }
  | {
      type: "message:streaming:end";
      channelId: string;
      messageId: string;
      finalContent: string;
    };
```
