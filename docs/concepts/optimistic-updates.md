# Concept: Optimistic Updates with Nonce Pattern

## Overview

Client-side pattern for immediate UI feedback with server reconciliation using unique nonce identifiers. This enables latency-free user interactions while maintaining data consistency through deduplication.

## When to Use

- Any user action that creates data (messages, reactions, pins)
- When latency-free UI response is required
- Operations that may fail and need rollback
- Features where WebSocket events may arrive before or after REST responses

## How It Works

### Nonce Generation

Generate a unique identifier combining timestamp and random string:

```typescript
// apps/web/src/stores/messages.ts:213-217
function generateNonce(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}
```

The nonce serves two purposes:

1. **Temporary ID**: Used as the message ID until the server assigns a real one
2. **Deduplication key**: Matches optimistic state with server response

### Optimistic State Update

When user sends a message, immediately add it to state with `pending: true`:

```typescript
// apps/web/src/stores/messages.ts:307-334
sendMessage: (channelId: string, content: string) => {
  const nonce = generateNonce();
  const user = getCurrentUser();

  // Create optimistic message
  const optimisticMessage: Message = {
    id: nonce, // Temporary ID
    channelId,
    content,
    author: {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
    },
    createdAt: new Date().toISOString(),
    nonce, // Track for reconciliation
    pending: true, // Visual indicator for UI
  };

  // Add to state immediately
  set((state) => {
    const messages = new Map(state.messages);
    const channelMessages = messages.get(channelId) || [];
    messages.set(channelId, [...channelMessages, optimisticMessage]);
    return { messages };
  });

  // Send via WebSocket
  send({ type: "message:send", channelId, content, nonce });
};
```

### Server Reconciliation

When the server confirms the message (via WebSocket `message:new` event), match by nonce and replace:

```typescript
// apps/web/src/stores/messages.ts:527-571
handleMessageNew: (data: { message: Message; nonce?: string }) => {
  const { message, nonce } = data;

  set((state) => {
    const messages = new Map(state.messages);
    const channelMessages = [...(messages.get(message.channelId) || [])];

    if (nonce) {
      // Find optimistic message by nonce
      const optimisticIdx = channelMessages.findIndex((m) => m.nonce === nonce);

      if (optimisticIdx !== -1) {
        // Check if real message already exists (WebSocket arrived first)
        const realMessageIdx = channelMessages.findIndex(
          (m) => m.id === message.id,
        );

        if (realMessageIdx !== -1 && realMessageIdx !== optimisticIdx) {
          // Real message already exists, just remove optimistic
          channelMessages.splice(optimisticIdx, 1);
        } else {
          // Replace optimistic with real message
          channelMessages[optimisticIdx] = { ...message, pending: false };
        }
        messages.set(message.channelId, channelMessages);
        return { messages };
      }
    }

    // No nonce match - add as new message (from other users)
    const exists = channelMessages.some((m) => m.id === message.id);
    if (!exists) {
      messages.set(message.channelId, [...channelMessages, message]);
    }

    return { messages };
  });
};
```

### Race Condition Handling

The pattern handles two scenarios:

1. **REST response arrives first**: The response handler calls `handleMessageNew` with nonce to replace optimistic message
2. **WebSocket event arrives first**: The handler checks for duplicates before adding

```
Scenario 1 (REST first):
┌────────┐    REST POST     ┌────────┐
│ Client │ ───────────────▶ │ Server │
│        │ ◀─────────────── │        │
│  Replace optimistic      │        │
│  with real message        │        │
│        │    WebSocket     │        │
│        │ ◀─────────────── │        │
│  Already exists, ignore   │        │
└────────┘                  └────────┘

Scenario 2 (WebSocket first):
┌────────┐    REST POST     ┌────────┐
│ Client │ ───────────────▶ │ Server │
│        │    WebSocket     │        │
│        │ ◀─────────────── │        │
│  Match nonce, replace     │        │
│        │ ◀─────────────── │        │
│  REST response, match     │        │
│  nonce, already replaced  │        │
└────────┘                  └────────┘
```

### Error Handling and Rollback

If the server rejects the message, mark it as failed:

```typescript
// apps/web/src/stores/messages.ts:357-374
.catch((error) => {
  // Mark message as failed
  set((state) => {
    const messages = new Map(state.messages);
    const channelMessages = [...(messages.get(channelId) || [])];
    const idx = channelMessages.findIndex(m => m.nonce === nonce);

    if (idx !== -1) {
      channelMessages[idx] = {
        ...channelMessages[idx],
        error: "Failed to send",
        pending: false,
      };
      messages.set(channelId, channelMessages);
    }
    return { messages };
  });
});
```

### Deduplication Logic

Prevent duplicate messages using multiple checks:

```typescript
// Check by nonce (for own messages)
const optimisticIdx = channelMessages.findIndex((m) => m.nonce === nonce);

// Check by ID (for race conditions)
const realMessageIdx = channelMessages.findIndex((m) => m.id === message.id);

// Check existence before adding
const exists = channelMessages.some((m) => m.id === message.id);
```

## Example Usage

### Messages

See `apps/web/src/stores/messages.ts`:

- `sendMessage()` - Lines 307-385
- `handleMessageNew()` - Lines 527-571

### Direct Messages

See `apps/web/src/stores/dms.ts`:

- `DMMessageOptimistic` interface - Lines 32-36
- `sendMessage()` with nonce - Lines 348-390
- `handleDMMessageNew()` reconciliation - Lines 607-655

### Reactions

The pattern applies to reactions (without explicit nonce, using immediate state update):

```typescript
// apps/web/src/stores/messages.ts:626-703
addReaction: (messageId, channelId, emoji) => {
  // Optimistic update
  set((state) => {
    // Update reaction counts immediately
  });

  // Send via WebSocket
  send({ type: "reaction:add", messageId, emoji });
};
```

### Pins

See `apps/web/src/stores/messages.ts`:

- `pinMessage()` - Lines 895-951
- Optimistic update with immediate `isPinned: true`

## Related

- [event-types.md](event-types.md) - WebSocket event definitions including nonce
- [zustand-stores.md](zustand-stores.md) - State management patterns
- [f004-real-time-messaging.md](../features/f004-real-time-messaging.md) - Feature specification
