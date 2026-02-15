# Feature: Threads & Replies

**ID**: F011 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Users can start threaded conversations from any message, creating focused discussions that don't clutter the main channel feed. Thread replies appear in a dedicated side panel, while the parent message shows a reply count indicator. Real-time sync ensures all users see thread updates instantly.

## Why

- Keep channel conversations organized without sidebar discussions cluttering main feed
- Enable deeper discussions on specific topics without context loss
- Common feature expected in modern chat applications (Slack, Discord)
- Improves information retrieval by grouping related messages

## Acceptance Criteria

- [x] Users can start a thread from any message (requires initial reply)
- [x] Thread replies display in a side panel
- [x] Parent message shows thread indicator with reply count
- [x] Real-time sync: thread updates appear instantly for all users
- [x] Permission: SEND_MESSAGES required to create/reply to threads
- [x] Permission: MANAGE_MESSAGES allows archiving threads
- [x] Archived threads are read-only
- [x] File attachments supported in thread replies
- [x] Thread indicator shows last reply author and timestamp

## Technical Approach

### Components Affected

| Component      | Change | Details                                             |
| -------------- | ------ | --------------------------------------------------- |
| packages/types | Modify | Thread, ThreadSummary, ThreadWithPreview interfaces |
| packages/db    | Modify | threads table, messages.threadId column             |
| services/chat  | New    | thread-service.ts, thread-routes.ts                 |
| apps/gateway   | Modify | REST endpoints, WebSocket handlers                  |
| apps/web       | New    | ThreadPanel, ThreadIndicator components             |
| apps/web       | Modify | MessageItem, App layout, threads store              |

### Interface Contract

```typescript
// REST API
POST   /messages/:messageId/thread        → { thread, firstReply }
GET    /threads/:threadId                 → { thread: ThreadWithPreview }
GET    /threads/:threadId/messages        → { messages, hasMore }
POST   /threads/:threadId/messages        → { message, replyCount }
GET    /channels/:channelId/threads       → { threads: ThreadWithPreview[] }
POST   /threads/:threadId/archive         → { threadId, channelId }
POST   /threads/summaries                → { value: { [messageId]: ThreadSummary } }

// WebSocket Events (Client → Server)
'thread:create': { messageId: string; content: string; name?: string; nonce: string }
'thread:reply': { threadId: string; content: string; nonce: string }

// WebSocket Events (Server → Client)
'thread:created': { thread: ThreadWithPreview; firstReply: Message }
'thread:reply': { threadId; channelId; parentMessageId; message; replyCount }
'thread:updated': { threadId; channelId; parentMessageId; replyCount; lastReplyAt }
'thread:archived': { threadId; channelId; parentMessageId }

// Types
interface Thread {
  id: string;
  channelId: string;
  parentMessageId: string;
  name: string | null;
  creatorId: string;
  replyCount: number;
  lastReplyAt: Date | null;
  lastReplyAuthorId: string | null;
  archivedAt: Date | null;
  createdAt: Date;
}

interface ThreadSummary {
  id: string;
  replyCount: number;
  lastReplyAt: Date | null;
  lastReplyAuthor?: { id: string; username: string; avatarUrl: string | null };
}

interface ThreadWithPreview extends Thread {
  parentMessage: { id: string; content: string; author: UserPreview };
  lastReplyAuthor?: UserPreview;
}
```

### Data Changes

```sql
-- New threads table
CREATE TABLE threads (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id           UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  parent_message_id    UUID NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  name                 VARCHAR(100),
  creator_id           UUID NOT NULL REFERENCES users(id),
  reply_count          INTEGER NOT NULL DEFAULT 0,
  last_reply_at        TIMESTAMP,
  last_reply_author_id UUID REFERENCES users(id),
  archived_at          TIMESTAMP,
  created_at           TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_threads_channel ON threads(channel_id);
CREATE UNIQUE INDEX idx_threads_parent_message ON threads(parent_message_id);
CREATE INDEX idx_threads_last_reply ON threads(last_reply_at);

-- Messages table modification
ALTER TABLE messages ADD COLUMN thread_id UUID REFERENCES threads(id) ON DELETE CASCADE;
CREATE INDEX idx_messages_thread ON messages(thread_id);
CREATE INDEX idx_messages_thread_created ON messages(thread_id, created_at);
```

## Test Cases

| Scenario          | Given                     | When                     | Then                              |
| ----------------- | ------------------------- | ------------------------ | --------------------------------- |
| Create thread     | User has SEND_MESSAGES    | Starts thread with reply | Thread created, first reply added |
| Duplicate thread  | Thread exists for message | Starts thread again      | Error: THREAD_EXISTS              |
| Reply to thread   | User has SEND_MESSAGES    | Posts reply              | Message added, count incremented  |
| Reply to archived | Thread is archived        | Tries to reply           | Error: THREAD_ARCHIVED            |
| Archive thread    | User has MANAGE_MESSAGES  | Archives thread          | Thread becomes read-only          |
| Archive denied    | User lacks permission     | Tries to archive         | Error: PERMISSION_DENIED          |
| View thread       | User is member            | Opens thread panel       | Thread and replies displayed      |
| Real-time sync    | User A replies            | User B viewing           | User B sees reply instantly       |
| Deleted parent    | Parent message deleted    | User views thread        | Parent shows "[deleted]"          |
| Thread indicator  | Message has replies       | Viewing channel          | Shows reply count and last author |

## Implementation Notes

### One Thread Per Message

Each message can have at most one thread (enforced by unique constraint on `parent_message_id`). Creating a thread on a message that already has one returns `THREAD_EXISTS` error.

### Required Initial Reply

Threads require an initial reply when created. This prevents empty threads and ensures meaningful conversations:

```typescript
await createThread(messageId, userId, initialContent, name);
// Creates both thread and first reply atomically
```

### Batch Loading Thread Summaries

Thread summaries are batch-loaded to prevent N+1 queries when displaying channel messages:

```typescript
const summaries = await getThreadSummariesForMessages(messageIds);
// Returns Map<parentMessageId, ThreadSummary>
```

### Optimistic Updates

Thread replies use nonce-based optimistic updates:

```typescript
// Add optimistic message with nonce
set((state) => ({ threadMessages: [...messages, optimisticMessage] }));

// Send via WebSocket
send({ type: "thread:reply", threadId, content, nonce });

// On server response, replace by nonce match
if (message.nonce === existingMessage.nonce) {
  // Replace optimistic with confirmed
}
```

### Side Panel Layout

ThreadPanel slides in from the right when a thread is opened:

```css
.serverContent {
  display: flex;
}

.chatArea {
  flex: 1;
}

.threadPanel {
  width: 380px;
  border-left: 1px solid var(--color-border-subtle);
}
```

## Files Created/Modified

**New Files:**

- `services/chat/src/services/thread-service.ts`
- `services/chat/src/services/thread-service.test.ts`
- `services/chat/src/routes/thread-routes.ts`
- `apps/gateway/src/routes/thread-routes.ts`
- `apps/gateway/src/ws/thread-handlers.ts`
- `apps/web/src/stores/threads.ts`
- `apps/web/src/components/ThreadPanel/`
- `apps/web/src/components/ThreadIndicator/`

**Modified Files:**

- `packages/types/src/entities/index.ts` - Thread interfaces
- `packages/types/src/events/index.ts` - Thread events
- `packages/db/src/schema.ts` - threads table, messages.threadId
- `services/chat/src/lib/pubsub.ts` - Thread pub/sub functions
- `services/chat/src/index.ts` - Thread routes
- `apps/gateway/src/lib/chat-client.ts` - Thread client functions
- `apps/gateway/src/ws/websocket-handler.ts` - Thread event handlers
- `apps/gateway/src/index.ts` - Thread routes
- `apps/web/src/App.tsx` - ThreadPanel integration, thread handlers
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Thread UI

## Dependencies

- **Requires**: F004 (Real-time Messaging)
- **Extended by**: F043 (Agent-Centric Thread API) — agent-optimized thread discovery, context, activity, batch message endpoints

## Open Questions

None - all design decisions resolved during implementation:

- UI: Side panel (chosen over overlay/modal)
- Initial reply: Required when creating thread
- File attachments: Fully supported in thread replies
