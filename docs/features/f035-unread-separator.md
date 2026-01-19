# Feature: Unread Messages Separator

**ID**: F035 | **Status**: ✅ Done | **Priority**: P1 | **Size**: M

## What

Visual separation between read and unread messages when opening a channel. A Discord-style red "NEW" line appears above the first unread message, and the view automatically scrolls to that position.

## Why

- Users instantly see what's new without searching through messages
- Improves channel navigation when returning after being away
- Common UX pattern expected in modern chat applications
- Reduces cognitive load when catching up on conversations

## Acceptance Criteria

- [x] Red "NEW" separator line appears above first unread message
- [x] Initial scroll position is at the separator (not bottom)
- [x] Switching channels marks previous channel as read
- [x] Unmounting MessageList marks channel as read
- [x] No separator shown if all messages are read
- [x] No separator shown on first visit (new user in channel)
- [x] Separator only appears on initial fetch (not when loading history)
- [x] Read state persists across sessions (database-backed)

## Technical Approach

### Components Affected

| Component     | Change | Details                                           |
| ------------- | ------ | ------------------------------------------------- |
| packages/db   | Modify | channel_read_state table, schema update           |
| services/chat | New    | read-state-service.ts, read-state-routes.ts       |
| services/chat | Modify | message-service.ts (returns firstUnreadMessageId) |
| apps/gateway  | New    | read-state-routes.ts, chat-client functions       |
| apps/web      | New    | UnreadSeparator component                         |
| apps/web      | Modify | messages.ts store, MessageList component          |

### Interface Contract

```typescript
// REST API
GET    /api/v1/channels/:channelId/read-state         → { ok: boolean; value: ChannelReadStateInfo | null }
PUT    /api/v1/channels/:channelId/read-state         → { ok: boolean; value: ChannelReadStateInfo }
GET    /api/v1/servers/:serverId/unread-counts        → { ok: boolean; value: UnreadCount[] }

// Types
interface ChannelReadStateInfo {
  channelId: string;
  userId: string;
  lastReadAt: Date;
  lastReadMessageId: string | null;
}

interface UnreadCount {
  channelId: string;
  unreadCount: number;
  hasUnread: boolean;
}

// Modified getMessages response
interface GetMessagesResponse {
  messages: MessageWithAuthor[];
  hasMore: boolean;
  firstUnreadMessageId?: string | null; // F035: Added for initial fetch
}
```

### Data Changes

```sql
CREATE TABLE "channel_read_state" (
  "channel_id" uuid NOT NULL REFERENCES "channels"("id") ON DELETE CASCADE,
  "user_id" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "last_read_at" timestamp NOT NULL DEFAULT now(),
  "last_read_message_id" uuid REFERENCES "messages"("id") ON DELETE SET NULL,
  PRIMARY KEY("channel_id", "user_id")
);

CREATE INDEX "idx_channel_read_state_user" ON "channel_read_state"("user_id");
CREATE INDEX "idx_channel_read_state_channel" ON "channel_read_state"("channel_id");
```

## Test Cases

| Scenario               | Given                        | When                  | Then                                        |
| ---------------------- | ---------------------------- | --------------------- | ------------------------------------------- |
| First visit            | User never visited channel   | Opens channel         | No separator, scrolls to bottom             |
| Unread messages exist  | User has unread messages     | Opens channel         | Separator above first unread, scrolls there |
| All read               | User read all messages       | Opens channel         | No separator, scrolls to bottom             |
| Channel switch         | User viewing channel A       | Switches to channel B | Channel A marked as read                    |
| New message while away | User away from channel       | Returns to channel    | Separator above new messages                |
| Load history           | User scrolls up to load more | History loads         | No separator in history batch               |
| Send message           | User in channel              | Sends a message       | User clearly saw channel, implicitly read   |

## Implementation Notes

### Read State Timing

Read state is updated in these scenarios:

- **Channel switch**: Mark previous channel as read when switching
- **Component unmount**: Mark channel as read when leaving the view
- **Send message**: Implicitly read since user is active (handled by sendMessage flow)

NOT updated on:

- **Initial fetch**: Preserve separator visibility so user can see it
- **Loading history**: History is not "new" content

### Scroll Behavior

```typescript
// F035: Scroll to unread separator on initial load
useEffect(() => {
  if (messages.length > 0 && !hasScrolledToUnreadRef.current) {
    hasScrolledToUnreadRef.current = true;
    requestAnimationFrame(() => {
      if (firstUnreadId && unreadSeparatorRef.current) {
        unreadSeparatorRef.current.scrollIntoView({ block: "center" });
      } else {
        bottomRef.current?.scrollIntoView();
      }
    });
  }
}, [messages.length, firstUnreadId]);
```

### Design System Compliance

The separator uses design system tokens:

- Line color: `var(--color-error-500)` (#ef4444)
- Label: uppercase "NEW" with error color
- Typography: `var(--text-xs)`, `var(--font-semibold)`
- Spacing: `var(--space-*)` tokens

## Files Created/Modified

**New Files:**

- `packages/db/migrations/0015_add_channel_read_state.sql`
- `services/chat/src/services/read-state-service.ts`
- `services/chat/src/routes/read-state-routes.ts`
- `apps/gateway/src/routes/read-state-routes.ts`
- `apps/web/src/components/UnreadSeparator/UnreadSeparator.tsx`
- `apps/web/src/components/UnreadSeparator/UnreadSeparator.module.css`

**Modified Files:**

- `packages/db/src/schema.ts` - Added channelReadState table
- `services/chat/src/services/message-service.ts` - Returns firstUnreadMessageId
- `services/chat/src/index.ts` - Register read-state routes
- `apps/gateway/src/lib/chat-client.ts` - Read state functions
- `apps/gateway/src/index.ts` - Register routes
- `apps/web/src/stores/messages.ts` - Read state tracking
- `apps/web/src/components/MessageList/MessageList.tsx` - Render separator

---

## Edge Cases

| Case                    | Behavior                                              |
| ----------------------- | ----------------------------------------------------- |
| First visit             | No read state exists → no separator, create state     |
| All read                | lastReadAt newer than all messages → no separator     |
| Deleted first-unread    | Find next unread message (handled by createdAt query) |
| Pagination              | Separator only in initial fetch, not history loads    |
| New messages while away | Appear below current position, separator on return    |
