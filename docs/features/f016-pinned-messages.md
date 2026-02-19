# F016: Pinned Messages

**Status**: ✅ Done
**Size**: S
**Dependencies**: F004 (Real-time Messaging), F005 (Roles & Permissions)
**Started**: 2026-01-14
**Completed**: 2026-01-15

## Overview

Pinned messages allow users with MANAGE_MESSAGES permission to pin up to 50 messages per channel. Pinned messages are displayed in a dedicated side panel and show a visual badge in the chat interface. This feature helps users highlight important messages and quickly access critical information.

## Requirements

### Functional Requirements

1. **Pin/Unpin Operations**
   - Users with MANAGE_MESSAGES permission can pin any message
   - Users with MANAGE_MESSAGES permission can unpin any message (including others' pins)
   - Maximum 50 pinned messages per channel
   - Cannot pin deleted messages
   - Pinning already pinned messages returns error
   - Unpinning non-pinned messages returns error

2. **User Interface Display**
   - Pin icon in channel header showing count of pinned messages
   - Pin badge on pinned messages in chat thread
   - Pin/Unpin button in message action bar (hover overlay)
   - Dedicated pinned messages panel (side drawer, 420px width)
   - Pinned message banner at top of chat showing most recently pinned message

3. **Pinned Messages Panel**
   - Opens from channel header icon
   - Lists all pinned messages ordered by pin time (newest first)
   - Shows message content, author, pin timestamp, who pinned it
   - "Jump to message" button scrolls to message in main chat
   - Unpin button for users with MANAGE_MESSAGES permission
   - Displays "(X/50)" count of pins in header
   - Loading state while fetching pins
   - Empty state with helpful text when no pins exist

4. **Real-time Synchronization**
   - Pin/unpin WebSocket events broadcast to all connected clients
   - Optimistic UI updates on client (immediate feedback)
   - Confirmed updates from server match optimistic state
   - Multi-client sync via Redis pub/sub

### Technical Requirements

- **Database**: Add `pinnedAt` timestamp and `pinnedBy` user ID to messages table
- **Indexes**: Composite index on (channelId, pinnedAt) for efficient queries
- **Permissions**: Use existing MANAGE_MESSAGES permission (consistent with thread archiving)
- **Limits**: Enforce 50-message limit per channel with atomic query
- **Real-time**: Redis pub/sub for message:pinned and message:unpinned events

## Implementation Details

### Backend Implementation

**Database Schema** (`packages/db/migrations/0005_add_pinned_messages.sql`):

- Migration adds `pinned_at` timestamp column (nullable)
- Migration adds `pinned_by` uuid column (foreign key to users)
- Creates composite index on (channel_id, pinned_at)
- Creates partial index for counting pins (channel_id WHERE pinned_at IS NOT NULL AND deleted_at IS NULL)

**Schema Update** (`packages/db/src/schema.ts`):

- Added pinnedAt and pinnedBy columns to messages table
- Added channelPinnedIdx composite index

**Pin Service** (`services/chat/src/services/pin-service.ts`):

- `pinMessage(messageId, userId)` - Pin a message with MANAGE_MESSAGES check and 50-message limit
- `unpinMessage(messageId, userId)` - Unpin a message with MANAGE_MESSAGES check
- `getPinnedMessages(channelId, userId)` - Fetch all pinned messages for a channel (with permission check)
- `areMessagesPinned(messageIds[])` - Batch check if messages are pinned (prevents N+1 queries)
- Proper error handling with Result<T> pattern
- Permission checks via checkManageMessagesPermission()
- Atomic count queries to prevent race conditions on 50-message limit

**REST API** (`services/chat/src/routes/pin-routes.ts`):

- `POST /pins` - Pin a message (calls service, publishes Redis event)
- `DELETE /pins` - Unpin a message (calls service, publishes Redis event)
- `GET /pins/channel/:channelId` - Get all pinned messages for a channel (permission checked)

**Redis Pub/Sub** (`services/chat/src/lib/pubsub.ts`):

- `MessagePinnedEvent` - Includes channelId, messageId, pinnedBy user info, pinnedAt timestamp
- `MessageUnpinnedEvent` - Includes channelId, messageId
- `publishMessagePinned()` - Publishes to server:{serverId}:messages channel
- `publishMessageUnpinned()` - Publishes to server:{serverId}:messages channel

### Gateway Implementation

**WebSocket Handlers** (`apps/gateway/src/ws/pin-handlers.ts`):

- `handleMessagePin(userId, username, payload)` - Validates payload, calls Chat Service, returns response
- `handleMessageUnpin(userId, payload)` - Validates payload, calls Chat Service, returns response
- Proper error handling and payload validation

**Chat Client** (`apps/gateway/src/lib/chat-client.ts`):

- `pinMessage(messageId, userId)` - HTTP POST to Chat Service /pins
- `unpinMessage(messageId, userId)` - HTTP DELETE to Chat Service /pins
- `getPinnedMessages(channelId, userId)` - HTTP GET to Chat Service /pins/channel/:channelId

**WebSocket Handler Registration** (`apps/gateway/src/ws/websocket-handler.ts`):

- Imported pin-handlers module
- Registered `message:pin` and `message:unpin` event cases in switch statement
- Proper response handling and error logging

### Frontend Implementation

**Messages Store** (`apps/web/src/stores/messages.ts`):

- Add `isPinned`, `pinnedAt`, `pinnedBy` fields to Message interface
- Add `pinnedMessages` Map<channelId, Message[]> for storing pinned messages per channel
- Add `pinnedMessagesLoading` Map<channelId, boolean> for loading states
- Add `showPinnedPanel` Map<channelId, boolean> for panel visibility toggle
- Add `fetchPinnedMessages()` action
- Add `pinMessage()` and `unpinMessage()` actions with optimistic updates
- Add `togglePinnedPanel()` action
- Add WebSocket event handlers: `handleMessagePinned()`, `handleMessageUnpinned()`
- Register handlers in `setupMessageHandlers()`

**MessageItem Component** (`apps/web/src/components/MessageItem/MessageItem.tsx`):

- Add pin badge in message header showing "Pinned" indicator
- Add pin/unpin button in message action bar (between thread and edit buttons)
- Permission check before showing pin button (users with MANAGE_MESSAGES)

**PinnedMessagesPanel Component** (NEW):

- Side panel (420px width) showing all pinned messages
- Header with "Pinned Messages" title, count "(X/50)", close button
- Loading state while fetching
- Empty state with icon and helpful text
- Message list showing:
  - User avatar, username, timestamp
  - Message content (markdown rendered)
  - "Pinned by X" info
  - Unpin button
  - Jump to message button
- Use design system tokens for all styling

**PinnedMessageBanner Component** (NEW):

- Banner at top of chat area showing most recently pinned message
- Displays: pin icon, author avatar, truncated message content, timestamp
- "+X more" badge when multiple messages are pinned (clickable to open panel)
- Click banner to jump to original message in chat
- Keyboard accessible (focusable, Enter key works)
- Real-time updates when pins change
- Uses design system tokens for styling

**ChannelHeader Component** (`apps/web/src/components/ChannelHeader/`):

- Add pin icon button showing pinned message count badge
- Toggle pinned messages panel on click

## Acceptance Criteria

- [x] Database schema updated with migration
- [x] Schema.ts updated with pinned message columns
- [x] Pin service implemented with proper error handling
- [x] REST API routes implemented (pin, unpin, get)
- [x] Redis pub/sub events defined and published
- [x] WebSocket handlers created and registered
- [x] Chat client functions added to Gateway
- [x] Messages store updated (frontend)
- [x] MessageItem component updated (frontend)
- [x] PinnedMessagesPanel component created (frontend)
- [x] ChannelHeader updated with pin button (frontend)
- [x] PinnedMessageBanner component created (frontend)
- [x] Feature spec completed (this document)
- [x] Tests written (pin-service.test.ts)
- [x] Documentation updated

## Edge Cases Handled

1. **50-message limit reached**: Service returns PIN_LIMIT_REACHED error
2. **Deleted messages**: Cannot pin deleted messages (MESSAGE_DELETED error)
3. **Already pinned**: Cannot pin already pinned message (MESSAGE_ALREADY_PINNED error)
4. **Not pinned**: Cannot unpin non-pinned message (MESSAGE_NOT_PINNED error)
5. **Permission loss**: Users without MANAGE_MESSAGES don't see pin button
6. **Concurrent pins**: Atomic count query prevents exceeding 50-message limit
7. **Jump to missing message**: May need to load more history first

## Security Considerations

- **Permission Check**: Only MANAGE_MESSAGES permission holders can pin/unpin
- **Soft Deletes**: Cannot pin deleted messages; unpinning deleted message is allowed
- **Input Validation**: messageId and userId validated in routes
- **Rate Limiting**: Inherits from existing message action rate limits

## Testing Strategy

### Backend Tests (pin-service.test.ts)

- Pin message with MANAGE_MESSAGES permission ✓
- Reject pinning without permission
- Reject pinning already pinned message
- Reject pinning when limit reached (50 messages)
- Reject pinning deleted message
- Unpin message with permission ✓
- Reject unpinning without permission
- Reject unpinning non-pinned message
- Get pinned messages returns ordered list
- Get pinned messages for empty channel
- Batch check pinned status

### Frontend Tests (Planned)

- Store: Pin/unpin actions update state correctly
- Store: Optimistic updates work
- Store: WebSocket event handlers sync state
- Component: Pin badge displays for pinned messages
- Component: Pin button shows only for authorized users
- Component: Panel opens/closes correctly
- Component: Jump to message scrolls and highlights
- Integration: Multi-client sync via WebSocket

## Performance Considerations

- **Composite Index**: (channel_id, pinned_at) speeds up pin listing queries
- **Partial Index**: Only indexes non-deleted pins for count checks
- **Batch Loading**: `areMessagesPinned()` prevents N+1 queries for UI badges
- **Lazy Loading**: Panel fetches pins only when opened
- **Optimistic Updates**: Immediate UI feedback without server round-trip

## Future Enhancements

- Permission to control who can VIEW pinned messages (separate from who can pin)
- Export pinned messages to file (JSON, CSV, PDF)
- Pin messages in DMs (F013 extension)
- Notifications when someone pins your message
- Search within pinned messages
- Archive old pins without deleting them

## File Summary

### Created Files

1. `packages/db/migrations/0005_add_pinned_messages.sql` - Database migration
2. `services/chat/src/services/pin-service.ts` - Pin business logic
3. `services/chat/src/routes/pin-routes.ts` - REST API endpoints
4. `apps/gateway/src/ws/pin-handlers.ts` - WebSocket event handlers

### Modified Files

1. `packages/db/src/schema.ts` - Added pinned message columns to messages table
2. `services/chat/src/lib/pubsub.ts` - Added MessagePinnedEvent and MessageUnpinnedEvent types and publishers
3. `services/chat/src/index.ts` - Registered pin routes
4. `apps/gateway/src/lib/chat-client.ts` - Added pin operation functions
5. `apps/gateway/src/ws/websocket-handler.ts` - Registered pin handler cases
6. `BACKLOG.md` - Updated F016 status to "In Progress"

### Created (Frontend)

1. Updated `apps/web/src/stores/messages.ts` - Pin state, actions, handlers
2. Updated `apps/web/src/components/MessageItem/MessageItem.tsx` - Pin badge and button
3. Updated `apps/web/src/components/MessageItem/MessageItem.module.css` - Pin styles with animations
4. Created `apps/web/src/components/PinnedMessagesPanel/PinnedMessagesPanel.tsx` - Panel component
5. Created `apps/web/src/components/PinnedMessagesPanel/PinnedMessagesPanel.module.css` - Panel styles with kinetic animations
6. Created `apps/web/src/components/ChannelHeader/ChannelHeader.tsx` - Header with pin button
7. Created `apps/web/src/components/ChannelHeader/ChannelHeader.module.css` - Header styles
8. Updated `apps/web/src/App.tsx` - Integration and permission checks
9. Updated `apps/web/src/components/MessageList/MessageList.tsx` - Pass canManageMessages prop, render banner
10. Created `apps/web/src/components/PinnedMessageBanner/PinnedMessageBanner.tsx` - Banner at top of chat showing latest pin
11. Created `apps/web/src/components/PinnedMessageBanner/PinnedMessageBanner.module.css` - Banner styles
12. Created `apps/web/src/components/PinnedMessageBanner/index.ts` - Component export

## Implementation Progress

**Phase 1: Database Schema** - ✅ COMPLETE

- Migration created
- Schema.ts updated

**Phase 2: Backend Core** - ✅ COMPLETE

- Pin service implemented
- REST API routes created
- Redis pub/sub events implemented

**Phase 3: Gateway Integration** - ✅ COMPLETE

- WebSocket handlers created
- Chat client functions added
- Handler registration in websocket-handler.ts

**Phase 4: Frontend** - ✅ COMPLETE

- Messages store with pin state, actions, WebSocket handlers
- MessageItem with pin badge and button
- PinnedMessagesPanel side drawer component
- ChannelHeader with pin icon button
- Full App.tsx integration with permission checks

**Phase 5: Testing & Documentation** - ✅ COMPLETE

- Backend tests (pin-service.test.ts)
- Frontend tests (deferred to future)
- Documentation updated

## Notes

- System messages for "X pinned a message" notifications deferred to future enhancement
- DM pinning (F013 extension) deferred to future enhancement
- Multi-pin feature (one message pinned by multiple users) not currently supported
- Pin limit of 50 chosen to match Discord's approach while preventing clutter
