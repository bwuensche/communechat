# Concept: Event Types

## Overview

Type-safe WebSocket and Redis pub/sub event definitions. Events are organized into client→server, server→client, and Redis-specific categories to support real-time communication across the platform.

## When to Use

- WebSocket communication between clients and gateway
- Redis pub/sub for distributing events across service instances
- Any real-time feature (messaging, typing indicators, voice state, presence)

## How It Works

### Event Categories

```
Client ──WebSocket──▶ Gateway ──Redis Pub/Sub──▶ Chat Service
   │                     │
   ▼                     ▼
ClientToServerEvents   RedisMessageEvent
                       RedisVoiceEvent
   ▲                     │
   │                     ▼
ServerToClientEvents ◀── Gateway ◀── Redis Subscribe
```

### Client → Server Events

Events sent from the web client to the gateway:

```typescript
// packages/types/src/events/index.ts
export interface ClientToServerEvents {
  "message:send": MessageSendPayload;
  "message:edit": MessageEditPayload;
  "message:delete": MessageDeletePayload;
  "typing:start": TypingPayload;
  "typing:stop": TypingPayload;
  "presence:update": PresenceUpdatePayload;
}
```

### Server → Client Events

Events sent from the gateway to connected clients:

```typescript
export interface ServerToClientEvents {
  "message:new": MessageNewEvent;
  "message:updated": Message;
  "message:deleted": MessageDeletedEvent;
  "typing:update": TypingUpdateEvent;
  "presence:update": PresenceEvent;
  "voice:state": VoiceStateEvent;
  "member:join": MemberJoinEvent;
  "member:leave": MemberLeaveEvent;
  "server:update": ServerUpdateEvent;
  "channel:create": ChannelEvent;
  "channel:update": ChannelEvent;
  "channel:delete": ChannelDeleteEvent;
  "category:create": CategoryEvent;
  "category:update": CategoryEvent;
  "category:delete": CategoryDeleteEvent;
}
```

### Nonce Pattern for Optimistic Updates

The `nonce` field enables optimistic UI updates:

```typescript
// Client sends message with client-generated nonce
interface MessageSendPayload {
  channelId: string;
  content: string;
  nonce: string; // Client-generated unique ID
}

// Server echoes nonce back so client can match
interface MessageNewEvent extends Message {
  nonce?: string; // Present if this is the sender's own message
  author: { id: string; username: string /* ... */ };
}
```

**Usage:**

1. Client generates `nonce` and displays message immediately (optimistic)
2. Client sends `message:send` with `nonce`
3. Server broadcasts `message:new` with `nonce` to sender
4. Client matches `nonce` to replace optimistic message with real one

### Redis Pub/Sub Events

Discriminated unions for type-safe event handling:

```typescript
// Message channel: server:{serverId}:messages
export type RedisMessageEvent =
  | { type: "message:new"; message: Message }
  | { type: "message:updated"; message: Message }
  | { type: "message:deleted"; messageId: string; channelId: string }
  | ChannelCrudEvent; // channel:created/updated/deleted, category:created/updated/deleted

// Voice channel: server:{serverId}:voice
export type RedisVoiceEvent =
  | { type: "voice:join"; userId: string; channelId: string }
  | { type: "voice:leave"; userId: string; channelId: string }
  | { type: "voice:mute"; userId: string; muted: boolean }
  | { type: "voice:deafen"; userId: string; deafened: boolean }
  | { type: "voice:screen"; userId: string; streaming: boolean };
```

**Channel naming convention:**

- `server:{serverId}:messages` - Message events for a server
- `server:{serverId}:voice` - Voice state events for a server
- `user:{userId}:presence` - User presence updates (planned)

### Rich Event Data

Server→Client events include denormalized data to avoid extra lookups:

```typescript
interface MessageNewEvent extends Message {
  author: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  };
}

interface TypingUpdateEvent {
  channelId: string;
  users: Array<{ id: string; username: string }>;
}
```

## Example Usage

See these files:

- `packages/types/src/events/index.ts` - All event type definitions
- `apps/gateway/src/routes/auth-routes.ts` - Gateway routes (WebSocket planned)
- `docs/architecture/components/gateway.md` - WebSocket event contracts

## Related

- [optimistic-updates.md](optimistic-updates.md) - Full nonce pattern documentation with deduplication
- [websocket-lifecycle.md](websocket-lifecycle.md) - Connection management and message routing
- [Gateway WebSocket Interface](../architecture/components/gateway.md) - WebSocket interface spec
- [INTEGRATIONS.md](../architecture/INTEGRATIONS.md) - Redis pub/sub configuration
