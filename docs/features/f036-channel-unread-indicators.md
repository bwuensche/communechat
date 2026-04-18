# Feature: Channel Unread Indicators & Mentions

**ID**: F036 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Visual indicators in the channel list sidebar showing:

1. **Unread indicator** - White dot/bar for channels with unread messages
2. **Mention badge** - Red badge with count when user is @mentioned or @everyone is used

This builds on F035's read state tracking infrastructure.

## Why

- Users can quickly identify which channels have new messages
- Mentions are highlighted to draw attention to important messages
- Standard UX pattern in modern chat applications
- Reduces the need to check every channel manually

## Acceptance Criteria

- [x] Unread dot (white) appears on channels with unread messages
- [x] Left indicator bar appears on channels with unreads
- [x] Mention badge (red) with count appears when user is @mentioned
- [x] @everyone mentions trigger the mention badge for all users
- [x] @all is accepted as a case-insensitive alias for @everyone
- [x] Clicking channel clears its unread/mention indicators
- [x] New messages increment counters in real-time via WebSocket
- [x] Mention count shows "99+" for counts over 99
- [x] Channel name is bold when unread, extra bold when mentioned

## Technical Approach

### Components Affected

| Component      | Change | Details                                       |
| -------------- | ------ | --------------------------------------------- |
| packages/db    | Modify | messages table - add mention columns          |
| services/chat  | Modify | message-service.ts - parse/store mentions     |
| services/chat  | Modify | read-state-service.ts - add mention counts    |
| services/chat  | Modify | pubsub.ts - add mentions to message:new event |
| apps/gateway   | Modify | chat-client.ts - update UnreadCount interface |
| apps/web       | New    | stores/unread.ts - unread state management    |
| apps/web       | Modify | ChannelList component - render indicators     |
| apps/web       | Modify | App.tsx - integrate unread handlers           |
| packages/types | Modify | entities/index.ts - add mention fields        |

### Interface Contract

```typescript
// Extended UnreadCount (from F035)
interface UnreadCount {
  channelId: string;
  unreadCount: number;
  hasUnread: boolean;
  mentionCount: number; // F036: Count of unread @mentions
  hasMention: boolean; // F036: Quick check for mentions
}

// Message mentions (stored in DB)
interface Message {
  // ... existing fields
  mentionsUserIds?: string[]; // F036: Array of mentioned user IDs
  mentionsEveryone?: boolean; // F036: Whether @everyone was used
}

// WebSocket message:new event (extended)
interface MessageNewEvent {
  type: "message:new";
  channelId: string;
  message: {
    // ... existing fields
    mentionsUserIds?: string[]; // F036
    mentionsEveryone?: boolean; // F036
  };
}
```

### Data Changes

```sql
-- F036: Add mention columns to messages table
ALTER TABLE "messages" ADD COLUMN "mentions_user_ids" jsonb NOT NULL DEFAULT '[]';
ALTER TABLE "messages" ADD COLUMN "mentions_everyone" boolean NOT NULL DEFAULT false;

-- GIN index for efficient queries on mentioned user IDs
CREATE INDEX "idx_messages_mentions" ON "messages" USING GIN ("mentions_user_ids");

-- Index for @everyone mentions
CREATE INDEX "idx_messages_mentions_everyone" ON "messages" ("channel_id", "mentions_everyone")
  WHERE "mentions_everyone" = true;
```

### Mention Parsing Logic

```typescript
// Extract @mentions from message content
function extractMentions(content: string): {
  usernames: string[];
  mentionsEveryone: boolean;
} {
  const mentionRegex = /@([a-zA-Z0-9_]{1,32})/g;
  const matches = content.matchAll(mentionRegex);

  const usernames: string[] = [];
  let mentionsEveryone = false;

  for (const match of matches) {
    const username = match[1];
    const lower = username.toLowerCase();
    // `@all` is an alias for `@everyone` (both case-insensitive)
    if (lower === "everyone" || lower === "all") {
      mentionsEveryone = true;
    } else {
      if (!usernames.includes(username)) {
        usernames.push(username);
      }
    }
  }

  return { usernames, mentionsEveryone };
}
```

**`@all` alias**: `@all` is treated identically to `@everyone` by both the
gateway parser and the web renderer (`ChatMarkdown` highlights it with the
`mention-everyone` class). Case-insensitive and word-bounded, so `@allen` is
still resolved as a username. The `MentionEveryone` role permission gates
both keywords — no schema change. A member who registers the username `all`
can still receive DMs and be addressed by ID, but in a server message `@all`
will trigger the mass mention rather than pinging them individually (same
precedent as `@everyone`). The autocomplete dropdown does not synthesize a
mass-mention entry for either keyword; users type them verbatim.

## Test Cases

| Scenario                | Given                       | When                       | Then                          |
| ----------------------- | --------------------------- | -------------------------- | ----------------------------- |
| Unread without mentions | User has unread in #general | Views channel list         | White dot on #general         |
| Unread with mention     | User @mentioned in #random  | Views channel list         | Red badge with "1" on #random |
| @everyone mention       | @everyone in #announcements | Views channel list         | Red badge on #announcements   |
| Clear on click          | Channel has unreads         | User clicks channel        | Indicators disappear          |
| Real-time increment     | User in another channel     | New message with @username | Badge increments immediately  |
| Many mentions           | 150 mentions in channel     | Views channel list         | Badge shows "99+"             |
| Own message             | User sends @mention         | Views channel list         | No self-increment             |

## Files Created/Modified

**New Files:**

- `packages/db/migrations/0016_add_message_mentions.sql` - Migration for mention columns
- `apps/web/src/stores/unread.ts` - Unread state management store

**Modified Files:**

- `packages/db/src/schema.ts` - Added mentionsUserIds, mentionsEveryone columns
- `packages/types/src/entities/index.ts` - Added mention fields to Message
- `services/chat/src/services/message-service.ts` - Parse and store mentions
- `services/chat/src/services/read-state-service.ts` - Add mention counts
- `services/chat/src/lib/pubsub.ts` - Add mentions to message:new event
- `apps/gateway/src/lib/chat-client.ts` - Update UnreadCount interface
- `apps/web/src/components/ChannelList/ChannelList.tsx` - Render indicators
- `apps/web/src/components/ChannelList/ChannelList.module.css` - Indicator styles
- `apps/web/src/App.tsx` - Integrate unread handlers

## Design Decisions

1. **Unread display**: Simple white dot for unreads, numeric red badge only for mentions
2. **@everyone**: Treated the same as personal @username mentions (red badge with count)
3. **@role mentions**: Deferred to future iteration (complex due to dynamic role membership)
4. **Mention storage**: JSONB array for user IDs enables efficient containment queries

## Edge Cases

| Case              | Behavior                                            |
| ----------------- | --------------------------------------------------- |
| Self-mention      | Own @username in own message doesn't trigger badge  |
| Invalid @username | Non-existent usernames silently ignored             |
| Deleted message   | Mentions cleared (uses deletedAt check)             |
| Thread replies    | Only count main channel messages (threadId IS NULL) |
| First visit       | All messages shown as unread, mentions counted      |

## Out of Scope

- @role mentions (requires role membership tracking)
- Push notifications
- Desktop notifications
- Muted channel handling

---

## Enhancement: @Mentions Autocomplete (2026-01-19)

**What**: Added frontend autocomplete UI for @mentions in the message composer. Type `@` to see matching server members.

**New Files Created**:

- `apps/web/src/hooks/useMentionSearch.ts` - Hook for member search with debounce
- `apps/web/src/components/MentionAutocomplete/` - Autocomplete popup component
- `apps/web/src/components/DMMentionAutocomplete/` - DM participant autocomplete

**API Endpoint Added**:

```
GET /api/v1/servers/:serverId/members/search?q=<query>&limit=8
→ { members: MemberSearchResult[] }
```

**MemberSearchResult Type**:

```typescript
interface MemberSearchResult {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  nickname: string | null;
}
```

**Integration Points**:

- `MessageComposer.tsx` - Detects `@` pattern, shows autocomplete, inserts `@username `
- `DMComposer.tsx` - Uses local participant filtering (no API call)
- `CommandAutocomplete.tsx` - Tab on no-option commands does quick-insert
