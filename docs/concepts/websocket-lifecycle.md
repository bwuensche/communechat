# Concept: WebSocket Connection Lifecycle

## Overview

Real-time connection management including authentication via httpOnly cookies, subscription tracking with Redis pub/sub, message routing, client reconnection with exponential backoff, and cleanup on disconnect.

## When to Use

- Building features that need real-time updates
- Understanding how events flow from client to server
- Debugging connection issues
- Adding new WebSocket event handlers

## How It Works

### Architecture Overview

```
┌─────────────────────┐     WebSocket      ┌─────────────────────┐
│    Web Client       │ ◀────────────────▶ │      Gateway        │
│  (websocket.ts)     │                    │  (Bun WebSocket)    │
└─────────────────────┘                    └─────────────────────┘
                                                     │
                                           ┌─────────┴─────────┐
                                           ▼                   ▼
                                    ┌────────────┐      ┌────────────┐
                                    │   Redis    │      │  Database  │
                                    │  Pub/Sub   │      │ (Postgres) │
                                    └────────────┘      └────────────┘
```

### Connection Establishment

**Client Side (`apps/web/src/stores/websocket.ts`):**

```typescript
connect: () => {
  // Build WebSocket URL - auth via httpOnly cookies (automatic)
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = window.location.host;
  const wsUrl = `${protocol}//${host}/ws`;

  const newSocket = new WebSocket(wsUrl);

  newSocket.onopen = () => {
    console.log("WebSocket connected");
    reconnectAttempts = 0; // Reset on successful connection
    set({ socket: newSocket, connected: true, connecting: false });
  };
  // ...
};
```

**Server Side (`apps/gateway/src/ws/websocket-handler.ts:800-830`):**

```typescript
export async function upgradeToWebSocket(
  request: Request,
): Promise<WSData | null> {
  // Get token from httpOnly cookie (browser sends automatically)
  const cookieHeader = request.headers.get("cookie");
  const cookies = parseCookies(cookieHeader);
  const token = cookies["access_token"];

  if (!token) return null;

  // Verify JWT token
  const result = await verifyToken(token);
  if (!result.ok || result.value.type !== "access") return null;

  const userId = result.value.userId;
  const username = await getUsername(userId);

  return { userId, username };
}
```

### Server-Side Connection Tracking

The connection manager maintains three Maps for efficient routing:

```typescript
// apps/gateway/src/ws/connection-manager.ts

// Map: userId -> UserConnection (1:1 - single connection per user)
const connections = new Map<string, UserConnection>();

// Map: serverId -> Set<userId> (for server broadcasts)
const serverUsers = new Map<string, Set<string>>();

// Map: channelId -> Set<userId> (for channel-specific events)
const channelUsers = new Map<string, Set<string>>();

interface UserConnection {
  ws: ServerWebSocket<WSData>;
  userId: string;
  username: string;
  serverIds: Set<string>;
  unsubscribes: Map<string, () => void>; // Redis cleanup functions
  dmUnsubscribe?: () => void; // DM channel cleanup
}
```

### Adding a Connection

```typescript
// apps/gateway/src/ws/connection-manager.ts:35-77
export async function addConnection(
  userId: string,
  username: string,
  ws: ServerWebSocket<WSData>,
  serverIds: string[],
): Promise<void> {
  // Force single connection per user
  if (connections.has(userId)) {
    await removeConnection(userId);
  }

  const conn: UserConnection = {
    ws,
    userId,
    username,
    serverIds: new Set(serverIds),
    unsubscribes: new Map(),
  };

  connections.set(userId, conn);

  // Subscribe to Redis for each server
  for (const serverId of serverIds) {
    serverUsers.get(serverId)?.add(userId) ||
      serverUsers.set(serverId, new Set([userId]));

    const unsubscribe = await subscribeToServer(serverId, (event) => {
      handleRedisEvent(serverId, event);
    });
    conn.unsubscribes.set(serverId, unsubscribe);
  }

  // Subscribe to user's DM channel
  const dmUnsubscribe = await subscribeToUserDM(userId, (event) => {
    handleDMEvent(userId, event);
  });
  conn.dmUnsubscribe = dmUnsubscribe;
}
```

### Message Routing

The gateway routes messages based on event type. Events that are broadcast via Redis pub/sub (messages, reactions, pins, threads, DM send) only send a direct `ws.send()` for errors — success events arrive solely via the Redis broadcast path to avoid duplicate delivery. Other events (voice, presence, streams, games) still send responses directly.

```typescript
// apps/gateway/src/ws/websocket-handler.ts:281-730
async message(ws, message) {
  const data = JSON.parse(message);

  switch (data.type) {
    // Redis-broadcast events: only send errors directly
    case "message:send":
      response = await handleMessageSend(userId, username, data);
      if (response.type === "error") {
        ws.send(JSON.stringify(response));
      }
      // Success arrives via Redis pub/sub broadcast
      break;

    // Non-broadcast events: always send response directly
    case "voice:join":
      response = await handleVoiceJoin(userId, data);
      ws.send(JSON.stringify(response));
      break;

    // No-response events
    case "typing:start":
      await handleTypingStart(userId, username, data);
      break;
    // ... 40+ event types
  }
}
```

### Broadcasting Events

```typescript
// apps/gateway/src/ws/connection-manager.ts:139-173

// Broadcast to all users in a server
export function broadcastToServer(
  serverId: string,
  event: unknown,
  excludeUserId?: string,
): void {
  const userIds = serverUsers.get(serverId);
  if (!userIds) return;

  const message = JSON.stringify(event);
  for (const userId of userIds) {
    if (userId === excludeUserId) continue;
    const conn = connections.get(userId);
    conn?.ws.send(message);
  }
}

// Send to specific user
export function sendToUser(userId: string, event: unknown): void {
  const conn = connections.get(userId);
  conn?.ws.send(JSON.stringify(event));
}
```

### Client-Side Event Handling

The client uses a handler registry pattern:

```typescript
// apps/web/src/stores/websocket.ts:26-98

// Store handlers outside Zustand (avoids serialization)
const handlers = new Map<string, Set<EventHandler>>();

// In onmessage:
newSocket.onmessage = (event) => {
  const data = JSON.parse(event.data);
  const type = data.type;

  // Call type-specific handlers
  handlers.get(type)?.forEach(handler => handler(data));

  // Call wildcard handlers (for debugging/logging)
  handlers.get("*")?.forEach(handler => handler(data));
};

// Registration API
addHandler: (type: string, handler: EventHandler) => {
  if (!handlers.has(type)) handlers.set(type, new Set());
  handlers.get(type)!.add(handler);
},

removeHandler: (type: string, handler: EventHandler) => {
  handlers.get(type)?.delete(handler);
},
```

### Client Reconnection (Exponential Backoff)

```typescript
// apps/web/src/stores/websocket.ts:173-194

const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY = 1000; // 1 second
let reconnectAttempts = 0;

function attemptReconnect() {
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    useWebSocketStore.setState({
      error: "Connection lost. Please refresh the page.",
    });
    return;
  }

  // Exponential backoff: 1s, 2s, 4s, 8s, 16s
  const delay = RECONNECT_BASE_DELAY * Math.pow(2, reconnectAttempts);
  reconnectAttempts++;

  console.log(
    `Reconnecting in ${delay}ms (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`,
  );

  setTimeout(() => {
    useWebSocketStore.getState().connect();
  }, delay);
}

// Triggered on close (except normal close or auth failure)
newSocket.onclose = (event) => {
  if (event.code !== 1000 && event.code !== 4001) {
    attemptReconnect();
  }
};
```

### Cleanup on Disconnect

```typescript
// apps/gateway/src/ws/websocket-handler.ts:746-773
async close(ws) {
  const userId = ws.data?.userId;
  if (!userId) return;

  // Remove from connection manager (cleans up Redis subscriptions)
  await removeConnection(userId);

  // Clean up typing indicators
  await removeUserFromAllTyping(userId);
  await removeUserFromAllDMTyping(userId);

  // Leave voice channels
  await handleVoiceDisconnect(userId);

  // Leave active games
  await handleGameDisconnect(userId);
  await handleSettlersDisconnect(userId);

  // Set presence offline
  await handlePresenceOffline(userId);
}

// apps/gateway/src/ws/connection-manager.ts:82-114
export async function removeConnection(userId: string): Promise<void> {
  const conn = connections.get(userId);
  if (!conn) return;

  // Unsubscribe from all Redis channels
  for (const unsubscribe of conn.unsubscribes.values()) {
    unsubscribe();
  }
  conn.dmUnsubscribe?.();

  // Remove from server tracking
  for (const serverId of conn.serverIds) {
    serverUsers.get(serverId)?.delete(userId);
    if (serverUsers.get(serverId)?.size === 0) {
      serverUsers.delete(serverId);
    }
  }

  // Remove from channel tracking
  for (const [channelId, users] of channelUsers) {
    users.delete(userId);
    if (users.size === 0) channelUsers.delete(channelId);
  }

  connections.delete(userId);
}
```

### Connection Flow Diagram

Both WebSocket messages and REST API requests (e.g., file uploads) follow the same single-delivery pattern: the Chat Service publishes once to Redis, and the event arrives to clients solely via the WebSocket broadcast. The REST API response is NOT used for event delivery.

```
Client                     Gateway                    Redis
  │                           │                         │
  │──── WS Upgrade ──────────▶│                         │
  │     (cookies sent)        │                         │
  │                           │── Verify JWT ──▶        │
  │                           │◀─────────────────       │
  │                           │                         │
  │                           │── Get user servers ─▶   │
  │◀─── connected ────────────│                         │
  │                           │── Subscribe ───────────▶│
  │                           │   server:{id}:messages  │
  │                           │   user:{id}:dm          │
  │                           │                         │
  │──── message:send ────────▶│                         │
  │  (WS or REST with nonce)  │── POST /messages ──────▶│
  │                           │   (Chat Service publishes)
  │◀─── message:new ──────────│◀── Broadcast ──────────│
  │  (single delivery path)   │                         │
  │                           │                         │
  │──── close ───────────────▶│                         │
  │                           │── Unsubscribe ─────────▶│
  │                           │── Cleanup (typing, voice)
```

## Example Usage

### Setting Up Message Handlers

```typescript
// apps/web/src/stores/messages.ts:1211-1290
export function setupMessageHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const { handleMessageNew, handleMessageUpdated, ... } = useMessagesStore.getState();

  addHandler("message:new", onMessageNew);
  addHandler("message:updated", onMessageUpdated);
  addHandler("typing:update", onTypingUpdate);

  // Return cleanup function
  return () => {
    removeHandler("message:new", onMessageNew);
    removeHandler("message:updated", onMessageUpdated);
    // ...
  };
}
```

### Monitoring Connection Status

```typescript
// In a React component
const { connected, error, connect } = useWebSocketStore();

useEffect(() => {
  if (!connected && !error) {
    connect();
  }
}, [connected, error]);

if (!connected) {
  return <ConnectionStatus error={error} />;
}
```

## Related

- [event-types.md](event-types.md) - WebSocket event definitions
- [optimistic-updates.md](optimistic-updates.md) - Nonce pattern for message reconciliation
- [Gateway WebSocket Interface](../architecture/components/gateway.md) - Gateway WebSocket interface contract
- [INTEGRATIONS.md](../architecture/INTEGRATIONS.md) - Redis pub/sub configuration
