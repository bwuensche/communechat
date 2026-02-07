# Feature: Real-time Messaging

**ID**: F004 | **Status**: ✅ Done | **Priority**: P0 | **Size**: L

## What

Users can send, receive, edit, and delete messages in text channels. Messages appear instantly for all users in the channel via WebSocket. Messages support markdown formatting and show author, timestamp, and edit status.

## Why

Messaging is the core communication feature. Real-time delivery is essential for a chat platform to feel responsive and engaging.

## Acceptance Criteria

- [ ] Users with SEND_MESSAGES permission can post to text channels
- [ ] Messages appear instantly (<100ms) for all users in the channel
- [ ] Messages are persisted to database
- [ ] Messages support markdown: bold, italic, code, code blocks (with syntax highlighting), links, lists
- [ ] Markdown rendering works consistently in channels, DMs, threads, and pinned messages
- [ ] Messages display author username, avatar, and timestamp
- [ ] Messages show "edited" indicator if modified
- [ ] Users can edit their own messages
- [ ] Users can delete their own messages
- [ ] Users with MANAGE_MESSAGES can delete any message
- [ ] Deleted messages show "[deleted]" to maintain conversation flow
- [ ] Message history loads on channel join (50 messages default)
- [ ] Infinite scroll loads older messages (pagination cursor-based)
- [ ] Typing indicators show when users are composing
- [ ] Mentions: @username, @everyone (if permitted)
- [ ] Messages have max length of 2000 characters

## Technical Approach

### Components Affected

| Component     | Change | Details                   |
| ------------- | ------ | ------------------------- |
| packages/db   | New    | Message schema, indexes   |
| services/chat | New    | Message handlers, pub/sub |
| apps/gateway  | Modify | WebSocket message events  |
| apps/web      | New    | Chat UI, message composer |

### Interface Contract

```typescript
// REST API

// GET /api/v1/channels/:channelId/messages
interface GetMessagesRequest {
  limit?: number; // default 50, max 100
  before?: string; // cursor (message ID)
  after?: string; // cursor (message ID)
}
interface GetMessagesResponse {
  messages: Message[];
  hasMore: boolean;
}

// POST /api/v1/channels/:channelId/messages
interface CreateMessageRequest {
  content: string; // max 2000 chars
}

// PATCH /api/v1/messages/:id
interface UpdateMessageRequest {
  content: string;
}

// DELETE /api/v1/messages/:id

// WebSocket Events

// Client → Server
interface ClientToServerEvents {
  "message:send": {
    channelId: string;
    content: string;
    nonce: string; // Client-generated ID for optimistic updates
  };
  "message:edit": {
    messageId: string;
    content: string;
  };
  "message:delete": {
    messageId: string;
  };
  "typing:start": {
    channelId: string;
  };
  "typing:stop": {
    channelId: string;
  };
}

// Server → Client
interface ServerToClientEvents {
  "message:new": Message & { nonce?: string };
  "message:updated": Message;
  "message:deleted": {
    messageId: string;
    channelId: string;
  };
  "typing:update": {
    channelId: string;
    users: Array<{ id: string; username: string }>;
  };
}
```

### Message Type

```typescript
interface Message {
  id: string;
  channelId: string;
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
  content: string;
  editedAt: string | null;
  createdAt: string;
}
```

### Data Changes

```sql
-- Migration: 0004_create_messages.ts

CREATE TABLE messages (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  author_id  UUID NOT NULL REFERENCES users(id),
  content    TEXT NOT NULL,
  edited_at  TIMESTAMP,
  deleted_at TIMESTAMP,  -- soft delete
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_messages_channel ON messages(channel_id);
CREATE INDEX idx_messages_channel_created ON messages(channel_id, created_at DESC);
CREATE INDEX idx_messages_author ON messages(author_id);
```

### Real-time Flow

```
1. User A types message
2. Client → Gateway (WS): { type: 'message:send', channelId, content, nonce }
3. Gateway validates auth, permission
4. Gateway → Chat Service (HTTP): POST /messages
5. Chat Service → PostgreSQL: INSERT message
6. Chat Service → Redis: PUBLISH server:{serverId}:messages
7. Gateway (subscribed to Redis) receives event
8. Gateway → All clients in channel (WS): { type: 'message:new', message }
9. Client A: confirms via nonce, removes optimistic message
10. Client B: renders new message
```

### Redis Pub/Sub

```typescript
// Channel pattern: server:{serverId}:messages
interface MessageEvent {
  type: "message:new" | "message:updated" | "message:deleted";
  channelId: string;
  message?: Message;
  messageId?: string;
}

// Typing indicators: typing:{channelId}
// SORTED SET with userId as member, timestamp as score
// Entries auto-expire (remove older than 10s)
```

## Test Cases

| Scenario             | Given                 | When                        | Then                         |
| -------------------- | --------------------- | --------------------------- | ---------------------------- |
| Send message         | SEND_MESSAGES perm    | WS message:send             | Message created, broadcasted |
| Send message no perm | No SEND_MESSAGES      | WS message:send             | Error, no broadcast          |
| Send too long        | >2000 chars           | WS message:send             | Error, validation            |
| Load history         | Channel with 100 msgs | GET /messages?limit=50      | 50 messages, hasMore=true    |
| Load more            | Has cursor            | GET /messages?before=cursor | Older messages               |
| Edit own message     | Author                | WS message:edit             | Updated, broadcasted         |
| Edit other's message | Not author            | WS message:edit             | Error                        |
| Delete own message   | Author                | WS message:delete           | Soft deleted, broadcasted    |
| Delete with perm     | MANAGE_MESSAGES       | WS message:delete           | Deleted                      |
| Typing indicator     | User typing           | WS typing:start             | Others see typing            |
| Typing timeout       | Stop typing           | After 10s silence           | Typing indicator removed     |
| Mention parse        | @username in content  | Send message                | Username highlighted         |
| Markdown render      | **bold** text         | Display message             | Bold rendered                |

## Dependencies

- **Requires**: F003 (Channels)
- **Blocks**: F009 (Files), F010 (Search), F011 (Threads), F012 (Reactions)

## Related Documentation

- [Event Types Concept](../concepts/event-types.md) - WebSocket and Redis event definitions
- [Service Layer Concept](../concepts/service-layer.md) - Backend service patterns
- [Chat Service Module](../../../services/chat/MODULE.md) - Chat service implementation

## Open Questions

- [ ] Should we support @role mentions in MVP?
- [ ] Embed previews for links (F015) - defer to later?
- [ ] Message attachments (F009) - separate feature or include?
- [ ] Should deleted messages be fully removed or show "[deleted]"?
