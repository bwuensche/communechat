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
- [x] One reaction per user per message (clicking different emoji replaces existing)
- [x] Permission: ADD_REACTIONS required to react
- [x] Permission: MANAGE_MESSAGES allows removing others' reactions

## Technical Approach

### Components Affected

| Component      | Change | Details                                  |
| -------------- | ------ | ---------------------------------------- |
| packages/types | Modify | ADD_REACTIONS permission, Reaction types |
| packages/db    | Modify | message_reactions table                  |
| services/chat  | New    | reaction-service.ts, reaction-routes.ts  |
| apps/gateway   | Modify | REST endpoints, WebSocket handlers       |
| apps/web       | New    | ReactionBar, EmojiPicker components      |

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
  UNIQUE (message_id, user_id)  -- One reaction per user per message
);

CREATE INDEX idx_reactions_message ON message_reactions(message_id);
CREATE INDEX idx_reactions_message_emoji ON message_reactions(message_id, emoji);
```

### Permission Bits

```typescript
ADD_REACTIONS: 1n << 17n; // Added to DEFAULT_PERMISSIONS
```

## Test Cases

| Scenario             | Given                      | When                     | Then                           |
| -------------------- | -------------------------- | ------------------------ | ------------------------------ |
| Add reaction         | User has ADD_REACTIONS     | Clicks emoji             | Reaction appears, count=1      |
| Toggle off           | User already reacted       | Clicks same emoji        | Reaction removed               |
| Replace reaction     | User reacted with 👍       | Clicks ❤️                | 👍 removed, ❤️ appears         |
| Idempotent add       | User reacted once          | Sends add again          | No error, same state           |
| Permission denied    | User lacks permission      | Tries to react           | Error: PERMISSION_DENIED       |
| Remove others        | User has MANAGE_MESSAGES   | Removes other's reaction | Reaction removed               |
| Remove others denied | User lacks MANAGE_MESSAGES | Tries to remove other's  | Error: PERMISSION_DENIED       |
| Real-time sync       | User A reacts              | User B is viewing        | User B sees reaction instantly |
| Deleted message      | Message is deleted         | User reacts              | Error: MESSAGE_NOT_FOUND       |

## Implementation Notes

### Batch Loading

Reactions are batch-loaded alongside messages using `getReactionsForMessages()` to prevent N+1 queries:

```typescript
const [attachmentsMap, reactionsMap] = await Promise.all([
  getAttachmentsViaGateway(messageIds),
  getReactionsForMessages(messageIds, userId),
]);
```

### One Reaction Per User

Uses PostgreSQL `ON CONFLICT DO UPDATE` to replace existing reaction when user reacts with a different emoji:

```typescript
// Check for existing reaction first
const existingReaction = await db.query.messageReactions.findFirst({
  where: and(
    eq(messageReactions.messageId, messageId),
    eq(messageReactions.userId, userId),
  ),
});

// If same emoji, return early (idempotent)
// If different emoji, upsert and emit removal event for old emoji
await db
  .insert(messageReactions)
  .values({ messageId, userId, emoji })
  .onConflictDoUpdate({
    target: [messageReactions.messageId, messageReactions.userId],
    set: { emoji, createdAt: new Date() },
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
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🎉"];
```

## Files Created/Modified

**New Files:**

- `services/chat/src/services/reaction-service.ts`
- `services/chat/src/services/reaction-service.test.ts`
- `services/chat/src/routes/reaction-routes.ts`
- `apps/gateway/src/ws/reaction-handlers.ts`
- `apps/web/src/components/ReactionBar/`
- `apps/web/src/components/EmojiPicker/`
- `apps/web/src/components/ReactionTooltip/` (enhancement)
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

---

## Enhancements (2026-01-14)

### Animation & Micro-interactions

| Enhancement            | Description                                                                 |
| ---------------------- | --------------------------------------------------------------------------- |
| Reaction pop animation | New reactions animate in with a satisfying bounce (`reactionPop` keyframes) |
| Staggered entrance     | Multiple reactions appear with staggered delays (40ms increments)           |
| Counter flip animation | Count changes animate with a slot-machine style flip                        |
| Wiggle on hover        | Emoji wiggles playfully when hovering reaction badge                        |
| Gradient glow          | Active (user-reacted) badges have a subtle glow effect                      |
| Fresh reaction pulse   | Newly added reactions get an extra pulse animation                          |

### Emoji Discovery Improvements

| Enhancement         | Description                                                                      |
| ------------------- | -------------------------------------------------------------------------------- |
| Emoji search        | Search bar with fuzzy matching on names and keywords                             |
| Recently used       | Last 16 emojis tracked in localStorage, shown in "Recent" tab                    |
| Category tabs       | Horizontal tabs for quick navigation: Recent, Smileys, Gestures, Hearts, Objects |
| Keyboard navigation | Arrow keys navigate grid, Enter selects, Escape closes                           |
| Extended emoji set  | 120+ emojis with searchable names and keywords                                   |
| Glassmorphism UI    | Picker has backdrop blur effect for modern look                                  |

### Rich Interactions

| Enhancement               | Description                                                    |
| ------------------------- | -------------------------------------------------------------- |
| ReactionTooltip component | Shows user avatars and names on hover (300ms delay)            |
| Quick react bar           | 4 quick reaction buttons (👍 ❤️ 😂 😮) appear on message hover |
| Slide-in animation        | Action bar slides in with spring animation on message hover    |

### Files Added/Modified (Enhancement)

**New Components:**

- `apps/web/src/components/ReactionTooltip/ReactionTooltip.tsx`
- `apps/web/src/components/ReactionTooltip/ReactionTooltip.module.css`
- `apps/web/src/components/ReactionTooltip/index.ts`

**Modified:**

- `apps/web/src/components/ReactionBar/ReactionBar.tsx` - Added tooltip integration, counter animation
- `apps/web/src/components/ReactionBar/ReactionBar.module.css` - Added animations, glow effects
- `apps/web/src/components/EmojiPicker/EmojiPicker.tsx` - Added search, tabs, keyboard nav, recent emojis
- `apps/web/src/components/EmojiPicker/EmojiPicker.module.css` - Added search, tabs, glassmorphism
- `apps/web/src/components/MessageItem/MessageItem.tsx` - Added quick react bar
- `apps/web/src/components/MessageItem/MessageItem.module.css` - Added quick react styles

---

## Enhancement: Emoji in Messages (2026-01-14)

### Summary

Users can now insert emojis directly in chat messages using three methods:

1. **Emoji picker button** - Click the 😊 button to open the emoji picker
2. **Colon shortcodes** - Type `:smile:` and it converts to 😊 on send
3. **Auto-suggest popup** - Type `:sm` and see matching emoji suggestions

### Features

| Feature                  | Description                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------ |
| Emoji picker in composer | Click emoji button next to send to open picker, insert at cursor position            |
| Colon shortcode syntax   | Type `:shortcode:` (e.g., `:fire:`, `:thumbsup:`, `:heart:`) and it converts on send |
| Auto-suggest popup       | After typing `:` + 2 characters, shows up to 8 matching emojis                       |
| Keyboard navigation      | Arrow keys to navigate, Enter/Tab to select, Escape to close                         |
| Cursor position aware    | Emojis insert at cursor position, not just at end                                    |
| Common aliases           | Supports Slack/Discord-style aliases like `:+1:`, `:lol:`, `:tada:`                  |

### Supported Shortcodes (Sample)

| Shortcode    | Emoji | Aliases                        |
| ------------ | ----- | ------------------------------ |
| `:smile:`    | 😄    |                                |
| `:thumbsup:` | 👍    | `:+1:`, `:thumbs_up:`          |
| `:heart:`    | ❤️    | `:love:`, `:red_heart:`        |
| `:fire:`     | 🔥    | `:lit:`, `:hot:`               |
| `:tada:`     | 🎉    | `:party:`, `:celebrate:`       |
| `:rocket:`   | 🚀    | `:ship_it:`                    |
| `:100:`      | 💯    | `:perfect:`                    |
| `:check:`    | ✅    | `:done:`, `:white_check_mark:` |
| `:thinking:` | 🤔    | `:think:`                      |
| `:pray:`     | 🙏    | `:thanks:`, `:please:`         |

See `apps/web/src/lib/emoji-data.ts` for the full list of 300+ emojis and aliases.

### Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                apps/web/src/lib/emoji-data.ts               │
│  - EMOJI_DATABASE (300+ emojis by category)                 │
│  - SHORTCODE_TO_EMOJI map (with aliases)                    │
│  - searchEmojis() - fuzzy search by name/keywords           │
│  - convertShortcodes() - transform :code: to emoji          │
└─────────────────────────────────────────────────────────────┘
                              │
          ┌───────────────────┼───────────────────┐
          ▼                   ▼                   ▼
   EmojiPicker         MessageComposer      EmojiAutocomplete
   (refactored)        DMComposer           (new component)
```

### Files Created

| File                                                                     | Purpose                                                              |
| ------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `apps/web/src/lib/emoji-data.ts`                                         | Shared emoji database, shortcode maps, search & conversion utilities |
| `apps/web/src/components/EmojiAutocomplete/EmojiAutocomplete.tsx`        | Auto-suggest dropdown component                                      |
| `apps/web/src/components/EmojiAutocomplete/EmojiAutocomplete.module.css` | Autocomplete styles                                                  |
| `apps/web/src/components/EmojiAutocomplete/index.ts`                     | Component re-export                                                  |

### Files Modified

| File                                                                 | Changes                                                |
| -------------------------------------------------------------------- | ------------------------------------------------------ |
| `apps/web/src/components/EmojiPicker/EmojiPicker.tsx`                | Refactored to import from shared emoji-data.ts         |
| `apps/web/src/components/MessageComposer/MessageComposer.tsx`        | Added emoji button, autocomplete, shortcode conversion |
| `apps/web/src/components/MessageComposer/MessageComposer.module.css` | Added emoji button and popover styles                  |
| `apps/web/src/components/DMComposer/DMComposer.tsx`                  | Added emoji button, autocomplete, shortcode conversion |
| `apps/web/src/components/DMComposer/DMComposer.module.css`           | Added emoji button and popover styles                  |

### Usage Examples

```tsx
// Typing in message composer:
"Hello :wave:"; // Sends as: "Hello 👋"
"Great job! :tada:"; // Sends as: "Great job! 🎉"
":+1: :fire:"; // Sends as: "👍 🔥"

// Click emoji button to open picker
// Type :sm → autocomplete shows: 😄 :smile:, 😊 :blush:, 😏 :smirk:, etc.
```
