# Feature: Direct Messages

**ID**: F013 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Users can send private messages to other users outside of servers. Supports both 1:1 conversations and group DMs (2-10 participants). Full feature parity with channel messages including markdown, file attachments, and emoji reactions.

## Why

- Private communication between users without server context
- Enables user-to-user conversations across different servers
- Group DMs allow small team coordination without creating a server
- Expected feature in modern communication platforms

## Acceptance Criteria

- [x] Users can search for other users by username
- [x] Users can start a 1:1 DM conversation
- [x] Users can create group DMs (2-10 participants)
- [x] Messages support markdown formatting
- [x] Messages support file attachments (shared with server files infrastructure)
- [x] Messages support emoji reactions
- [x] Real-time message delivery via WebSocket
- [x] Typing indicators show in conversations
- [x] Group DMs can have custom names
- [x] Participants can be added/removed from group DMs
- [x] findOrCreate prevents duplicate 1:1 conversations

## Technical Approach

### Components Affected

| Component      | Change | Details                                                                     |
| -------------- | ------ | --------------------------------------------------------------------------- |
| packages/types | Modify | DM types (DMConversation, DMMessage, etc.)                                  |
| packages/db    | Modify | dm_conversations, dm_participants, dm_messages, dm_message_reactions tables |
| packages/utils | Modify | DM validation schemas                                                       |
| services/chat  | New    | dm-service.ts, dm-reaction-service.ts, dm-routes.ts, dm-pubsub.ts           |
| apps/gateway   | New    | dm-routes.ts, dm-handlers.ts, dm-typing-service.ts, user-routes.ts          |

### Interface Contract

```typescript
// REST API
GET    /api/v1/dm/conversations                        → { conversations: DMConversationPreview[] }
POST   /api/v1/dm/conversations                        → { conversation: DMConversation }
POST   /api/v1/dm/conversations/find-or-create         → { conversation: DMConversation }
GET    /api/v1/dm/conversations/:id                    → { conversation: DMConversation }
PATCH  /api/v1/dm/conversations/:id                    → { conversation: DMConversation }
GET    /api/v1/dm/conversations/:id/messages           → { messages: DMMessageWithAuthor[], hasMore }
POST   /api/v1/dm/conversations/:id/messages           → { message: DMMessageWithAuthor }
PATCH  /api/v1/dm/messages/:id                         → { message: DMMessageWithAuthor }
DELETE /api/v1/dm/messages/:id                         → { ok: true }
PUT    /api/v1/dm/messages/:id/reactions/:emoji        → { ok: true }
DELETE /api/v1/dm/messages/:id/reactions/:emoji        → { ok: true }
POST   /api/v1/dm/conversations/:id/participants       → { ok: true }
DELETE /api/v1/dm/conversations/:id/participants/:uid  → { ok: true }
GET    /api/v1/users/search?q=:query                   → { users: UserSearchResult[] }

// WebSocket Events (Client → Server)
'dm:send':           { conversationId, content, nonce?, fileIds? }
'dm:edit':           { messageId, content }
'dm:delete':         { messageId }
'dm:typing':         { conversationId }
'dm:reaction:add':   { messageId, emoji }
'dm:reaction:remove': { messageId, emoji }

// WebSocket Events (Server → Client)
'dm:message:new':      { message, nonce? }
'dm:message:updated':  { message }
'dm:message:deleted':  { conversationId, messageId }
'dm:typing:update':    { conversationId, users: { userId, username }[] }
'dm:reaction:added':   { conversationId, messageId, emoji, userId, username }
'dm:reaction:removed': { conversationId, messageId, emoji, userId }
'dm:conversation:new': { conversation }

// Types
interface DMConversation {
  id: string;
  isGroup: boolean;
  name: string | null;       // Only for group DMs
  iconUrl: string | null;    // Only for group DMs
  creatorId: string;
  lastMessageAt: Date | null;
  lastMessagePreview: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface DMConversationPreview extends DMConversation {
  participants: DMParticipantInfo[];
  unreadCount?: number;
}

interface DMParticipant {
  conversationId: string;
  userId: string;
  joinedAt: Date;
  lastReadAt: Date | null;
  mutedUntil: Date | null;
}

interface DMMessage {
  id: string;
  conversationId: string;
  authorId: string;
  content: string;
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
}

interface DMMessageWithAuthor extends DMMessage {
  author: { id: string; username: string; avatarUrl: string | null };
  attachments?: FileAttachment[];
  reactions?: ReactionSummary[];
}
```

### Data Changes

```sql
-- DM Conversations
CREATE TABLE dm_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  is_group BOOLEAN NOT NULL DEFAULT false,
  name VARCHAR(100),
  icon_url TEXT,
  creator_id UUID NOT NULL REFERENCES users(id),
  last_message_at TIMESTAMP,
  last_message_preview VARCHAR(100),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- DM Participants
CREATE TABLE dm_participants (
  conversation_id UUID NOT NULL REFERENCES dm_conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at TIMESTAMP DEFAULT NOW(),
  last_read_at TIMESTAMP,
  muted_until TIMESTAMP,
  PRIMARY KEY (conversation_id, user_id)
);

-- DM Messages
CREATE TABLE dm_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES dm_conversations(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  edited_at TIMESTAMP,
  deleted_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT NOW()
);

-- DM Message Reactions
CREATE TABLE dm_message_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES dm_messages(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji VARCHAR(32) NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  UNIQUE(message_id, user_id, emoji)
);

-- Files table extension (nullable columns for DM support)
ALTER TABLE files ADD COLUMN dm_conversation_id UUID REFERENCES dm_conversations(id) ON DELETE SET NULL;
ALTER TABLE files ADD COLUMN dm_message_id UUID REFERENCES dm_messages(id) ON DELETE SET NULL;

-- Indexes
CREATE INDEX idx_dm_conversations_last_message ON dm_conversations(last_message_at DESC);
CREATE INDEX idx_dm_participants_user ON dm_participants(user_id);
CREATE INDEX idx_dm_messages_conversation ON dm_messages(conversation_id);
CREATE INDEX idx_dm_messages_conversation_created ON dm_messages(conversation_id, created_at DESC);
CREATE INDEX idx_dm_reactions_message ON dm_message_reactions(message_id);
CREATE INDEX idx_dm_reactions_message_emoji ON dm_message_reactions(message_id, emoji);
CREATE INDEX idx_files_dm_conversation ON files(dm_conversation_id);
CREATE INDEX idx_files_dm_message ON files(dm_message_id);
```

## Test Cases

| Scenario               | Given                         | When                             | Then                                        |
| ---------------------- | ----------------------------- | -------------------------------- | ------------------------------------------- |
| Create 1:1 DM          | User A and User B exist       | User A creates DM with B         | Conversation created, both are participants |
| Find existing DM       | 1:1 DM exists between A and B | User A calls findOrCreate with B | Returns existing conversation               |
| Create group DM        | 3 users exist                 | User creates group DM            | Conversation with isGroup=true created      |
| Send DM                | User is participant           | Sends message                    | Message created, broadcast to participants  |
| Edit own DM            | User authored message         | Edits message                    | Content updated, editedAt set               |
| Edit other's DM        | User did not author message   | Tries to edit                    | Error: PERMISSION_DENIED                    |
| Delete own DM          | User authored message         | Deletes message                  | Soft deleted, broadcast to participants     |
| Add participant        | Group DM, user is creator     | Adds new participant             | Participant added                           |
| Remove participant     | Group DM, user is creator     | Removes participant              | Participant removed                         |
| Leave group DM         | User is participant           | Leaves conversation              | User removed from participants              |
| Non-participant access | User not in conversation      | Tries to access                  | Error: NOT_PARTICIPANT                      |
| DM typing              | User starts typing            | Sends dm:typing                  | Other participants see typing indicator     |
| DM reaction            | User is participant           | Adds reaction                    | Reaction saved, broadcast to participants   |
| User search            | Users exist                   | Search with 3+ chars             | Matching users returned (excludes self)     |

## Implementation Notes

### Participant-Based Permissions

Unlike server channels with role-based permissions, DM permissions are simpler:

```typescript
export async function checkParticipant(
  userId: string,
  conversationId: string,
): Promise<DMPermissionResult> {
  const participant = await db.query.dmParticipants.findFirst({
    where: and(
      eq(dmParticipants.conversationId, conversationId),
      eq(dmParticipants.userId, userId),
    ),
  });

  if (!participant) {
    return {
      ok: false,
      error: { code: "NOT_PARTICIPANT", message: "Not a participant" },
    };
  }
  return { ok: true, value: participant };
}
```

### Find-or-Create for 1:1 DMs

Prevents duplicate 1:1 conversations by finding existing ones:

```typescript
export async function findOrCreateDM(
  userId: string,
  targetUserId: string,
): Promise<DMResult<DMConversation>> {
  // Find existing 1:1 conversation with exact 2 participants
  const existing = await db.execute(sql`
    SELECT dc.* FROM dm_conversations dc
    WHERE dc.is_group = false
    AND EXISTS (SELECT 1 FROM dm_participants dp WHERE dp.conversation_id = dc.id AND dp.user_id = ${userId})
    AND EXISTS (SELECT 1 FROM dm_participants dp WHERE dp.conversation_id = dc.id AND dp.user_id = ${targetUserId})
    AND (SELECT COUNT(*) FROM dm_participants dp WHERE dp.conversation_id = dc.id) = 2
    LIMIT 1
  `);

  if (existing.rows[0]) {
    return { ok: true, value: existing.rows[0] as DMConversation };
  }

  // Create new conversation
  return createConversation(userId, [targetUserId]);
}
```

### Redis Pub/Sub for DM Events

DM events broadcast to user-specific channels:

```typescript
// Channel: dm:user:{userId}
await publishDMMessageNew(conversationId, message, participantIds, nonce);

// Gateway subscribes each user to their DM channel on WebSocket connect
const dmUnsubscribe = await subscribeToUserDM(userId, (event: DMEvent) => {
  sendToUser(userId, event);
});
```

### Batch Loading Reactions

Same pattern as F012 to avoid N+1 queries:

```typescript
const reactionsMap = await getDMReactionsForMessages(messageIds, userId);

for (const message of messages) {
  message.reactions = reactionsMap.get(message.id) || [];
}
```

### User Search Rate Limiting

The user search endpoint requires minimum 3 characters to prevent enumeration:

```typescript
export const userSearchQuerySchema = z.object({
  q: z.string().min(3).max(32),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});
```

## Files Created/Modified

**New Files:**

- `services/chat/src/services/dm-service.ts`
- `services/chat/src/services/dm-service.test.ts`
- `services/chat/src/services/dm-reaction-service.ts`
- `services/chat/src/routes/dm-routes.ts`
- `services/chat/src/lib/dm-pubsub.ts`
- `apps/gateway/src/routes/dm-routes.ts`
- `apps/gateway/src/routes/user-routes.ts`
- `apps/gateway/src/ws/dm-handlers.ts`
- `apps/gateway/src/ws/dm-typing-service.ts`
- `apps/gateway/src/lib/dm-client.ts`
- `packages/db/drizzle/0003_add_direct_messages.sql`

**Modified Files:**

- `packages/types/src/entities/index.ts`
- `packages/db/src/schema.ts`
- `packages/utils/src/validation.ts`
- `services/chat/src/index.ts`
- `apps/gateway/src/index.ts`
- `apps/gateway/src/ws/connection-manager.ts`
- `apps/gateway/src/ws/websocket-handler.ts`
- `apps/gateway/src/lib/pubsub.ts`

**Frontend Files (Added):**

- `apps/web/src/stores/dms.ts` - Zustand store for DM state management
- `apps/web/src/components/DMSidebar/` - 380px sidebar with conversation list
- `apps/web/src/components/DMConversationItem/` - Single conversation preview row
- `apps/web/src/components/DMView/` - Main DM conversation view
- `apps/web/src/components/DMHeader/` - Participant info header
- `apps/web/src/components/DMMessageList/` - Scrollable messages with infinite scroll
- `apps/web/src/components/DMMessageItem/` - Single message display with edit/delete
- `apps/web/src/components/DMComposer/` - Message input with typing indicator
- `apps/web/src/components/CreateDMModal/` - User search and DM creation
- `apps/web/src/components/ServerList/ServerList.tsx` - Added DM button with unread badge
- `apps/web/src/App.tsx` - DM integration, WebSocket handlers, layout

## Frontend Implementation

### DM Store (`apps/web/src/stores/dms.ts`)

Zustand store managing all DM state:

```typescript
interface DMState {
  // Conversations
  conversations: DMConversationPreview[];
  conversationsLoading: boolean;
  currentConversationId: string | null;

  // Messages (Map for efficient lookup per conversation)
  messages: Map<string, DMMessageWithAuthor[]>;
  messagesLoading: Map<string, boolean>;
  messagesHasMore: Map<string, boolean>;

  // Real-time
  typingUsers: Map<string, TypingUser[]>;

  // User search
  searchQuery: string;
  searchResults: UserSearchResult[];
  searchLoading: boolean;

  // UI state
  sidebarOpen: boolean;
  createModalOpen: boolean;
}
```

### WebSocket Event Handlers

The `setupDMHandlers()` function registers listeners for real-time events:

```typescript
// Register in App.tsx useEffect
const dmCleanup = setupDMHandlers();

// Events handled:
// - dm:message:new → Add message to conversation
// - dm:message:updated → Update edited message
// - dm:message:deleted → Mark message as deleted
// - dm:typing:update → Update typing indicators
// - dm:reaction:added/removed → Update message reactions
// - dm:conversation:new → Add new conversation to list
```

### Optimistic Updates

Messages use nonce-based optimistic updates:

```typescript
const nonce = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

// Add optimistic message immediately (status: 'sending')
// When dm:message:new arrives with matching nonce, replace with real message
// On error, remove optimistic message and show error
```

### Component Hierarchy

```
App.tsx
├── ServerList (DM button with unread badge)
├── DMSidebar (when sidebarOpen)
│   └── DMConversationItem[]
├── DMView (when dmModeActive && currentConversationId)
│   ├── DMHeader
│   ├── DMMessageList
│   │   └── DMMessageItem[]
│   └── DMComposer
└── CreateDMModal (when createModalOpen)
```

### User Search Flow

1. User opens CreateDMModal
2. Types 3+ characters in search input
3. Debounced API call to `GET /api/v1/users/search?q=...`
4. Select user(s) for 1:1 or group DM
5. Call findOrCreate (1:1) or create (group) endpoint
6. Navigate to new conversation

## Future Enhancements

- Thread support in DM conversations (deferred from initial scope)
- Read receipts (last_read_at column is prepared)
- Mute conversations (muted_until column is prepared)
- Group DM avatars/icons
- Message search within DMs
