# Feature: Reactions & Emoji

**ID**: F012 | **Status**: ✅ Done | **Priority**: P1 | **Size**: S

## What

Users can add emoji reactions to messages. Reactions display below messages with counts and toggle on/off when clicked. Real-time sync ensures all users see reactions instantly.

## Why

- Quick, lightweight feedback without cluttering chat
- Express agreement, acknowledgment, or emotion efficiently
- Common feature expected in modern chat applications

## Acceptance Criteria

- [x] Users can add emoji reactions to messages
- [x] Reactions display below message with count
- [x] Clicking a reaction toggles it on/off
- [x] Real-time sync: reactions appear instantly for all users
- [x] Hover shows tooltip with reaction count
- [x] One reaction per emoji per user per message (idempotent)
- [x] Permission: ADD_REACTIONS required to react
- [x] Permission: MANAGE_MESSAGES allows removing others' reactions

## Technical Approach

### Components Affected

| Component | Change | Details |
|-----------|--------|---------|
| packages/types | Modify | ADD_REACTIONS permission, Reaction types |
| packages/db | Modify | message_reactions table |
| services/chat | New | reaction-service.ts, reaction-routes.ts |
| apps/gateway | Modify | REST endpoints, WebSocket handlers |
| apps/web | New | ReactionBar, EmojiPicker components |

### Interface Contract

```typescript
// REST API
PUT    /messages/:id/reactions/:emoji → { ok: boolean; value: Reaction }
DELETE /messages/:id/reactions/:emoji → { ok: boolean }
GET    /messages/:id/reactions        → { ok: boolean; value: ReactionSummary[] }

// WebSocket Events (Client → Server)
'reaction:add': { messageId: string; emoji: string }
'reaction:remove': { messageId: string; emoji: string }

// WebSocket Events (Server → Client)
'reaction:added': { messageId: string; emoji: string; userId: string; username: string }
'reaction:removed': { messageId: string; emoji: string; userId: string }

// Types
interface Reaction {
  id: string;
  messageId: string;
  userId: string;
  emoji: string;
  createdAt: Date;
}

interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];    // First 10 users
  hasReacted: boolean;  // Current user has reacted
}
```

### Data Changes

```sql
CREATE TABLE message_reactions (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji      VARCHAR(32) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW() NOT NULL,
  UNIQUE (message_id, user_id, emoji)
);

CREATE INDEX idx_reactions_message ON message_reactions(message_id);
CREATE INDEX idx_reactions_message_emoji ON message_reactions(message_id, emoji);
```

### Permission Bits

```typescript
ADD_REACTIONS: 1n << 17n  // Added to DEFAULT_PERMISSIONS
```

## Test Cases

| Scenario | Given | When | Then |
|----------|-------|------|------|
| Add reaction | User has ADD_REACTIONS | Clicks emoji | Reaction appears, count=1 |
| Toggle off | User already reacted | Clicks same emoji | Reaction removed |
| Idempotent add | User reacted once | Sends add again | No error, same state |
| Permission denied | User lacks permission | Tries to react | Error: PERMISSION_DENIED |
| Remove others | User has MANAGE_MESSAGES | Removes other's reaction | Reaction removed |
| Remove others denied | User lacks MANAGE_MESSAGES | Tries to remove other's | Error: PERMISSION_DENIED |
| Real-time sync | User A reacts | User B is viewing | User B sees reaction instantly |
| Deleted message | Message is deleted | User reacts | Error: MESSAGE_NOT_FOUND |

## Implementation Notes

### Batch Loading

Reactions are batch-loaded alongside messages using `getReactionsForMessages()` to prevent N+1 queries:

```typescript
const [attachmentsMap, reactionsMap] = await Promise.all([
  getAttachmentsViaGateway(messageIds),
  getReactionsForMessages(messageIds, userId),
]);
```

### Idempotent Add

Uses PostgreSQL `ON CONFLICT DO NOTHING` to make adding reactions idempotent:

```typescript
await db.insert(messageReactions)
  .values({ messageId, userId, emoji })
  .onConflictDoNothing({
    target: [messageReactions.messageId, messageReactions.userId, messageReactions.emoji],
  });
```

### Frontend Optimistic Updates

Reactions update optimistically in the UI, with rollback on server error:

```typescript
// Optimistic update
set((state) => {
  // Update local state immediately
});

// Send to server
ws.send(JSON.stringify({ type: 'reaction:add', ... }));

// Rollback on error (handled in WebSocket error handler)
```

### Quick Reactions

The EmojiPicker provides quick access to common reactions:

```typescript
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];
```

## Files Created/Modified

**New Files:**
- `services/chat/src/services/reaction-service.ts`
- `services/chat/src/services/reaction-service.test.ts`
- `services/chat/src/routes/reaction-routes.ts`
- `apps/gateway/src/ws/reaction-handlers.ts`
- `apps/web/src/components/ReactionBar/`
- `apps/web/src/components/EmojiPicker/`
- `packages/db/migrations/0002_add_message_reactions.sql`

**Modified Files:**
- `packages/types/src/entities/index.ts`
- `packages/db/src/schema.ts`
- `services/chat/src/services/message-service.ts`
- `services/chat/src/lib/pubsub.ts`
- `services/chat/src/index.ts`
- `apps/gateway/src/routes/message-routes.ts`
- `apps/gateway/src/ws/websocket-handler.ts`
- `apps/gateway/src/lib/pubsub.ts`
- `apps/gateway/src/lib/chat-client.ts`
- `apps/web/src/stores/messages.ts`
- `apps/web/src/components/MessageItem/MessageItem.tsx`
