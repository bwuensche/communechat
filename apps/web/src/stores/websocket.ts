// WebSocket connection store (F004c)

import { create } from "zustand";

// Event handler type
type EventHandler = (data: unknown) => void;

// Backfill handler: receives the current lastSeenByChannel snapshot and is
// responsible for fetching missed messages and feeding them into the store.
type BackfillHandler = (lastSeen: Map<string, string>) => Promise<void>;

interface WebSocketState {
  // Connection state
  socket: WebSocket | null;
  connected: boolean;
  connecting: boolean;
  error: string | null;

  lastSeenByChannel: Map<string, string>;

  // Actions
  connect: () => void;
  disconnect: () => void;
  send: (event: unknown) => boolean;

  updateLastSeen: (channelId: string, messageId: string) => void;

  // Event handler management
  addHandler: (type: string, handler: EventHandler) => void;
  removeHandler: (type: string, handler: EventHandler) => void;
}

// Store event handlers outside Zustand to avoid serialization issues
const handlers = new Map<string, Set<EventHandler>>();

// Registered backfill handlers (registered by setupMessageHandlers in
// messages.ts so the backfill runs through the same reducer path as live events).
const backfillHandlers = new Set<BackfillHandler>();

// Reconnection state
let reconnectAttempts = 0;
let reconnectTimeoutId: ReturnType<typeof setTimeout> | null = null;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY = 1000; // 1 second

export const useWebSocketStore = create<WebSocketState>((set, get) => ({
  socket: null,
  connected: false,
  connecting: false,
  error: null,
  lastSeenByChannel: new Map(),

  connect: () => {
    const { socket, connecting } = get();

    // Don't connect if already connected or connecting
    if (socket || connecting) {
      return;
    }

    set({ connecting: true, error: null });

    // Build WebSocket URL - auth via httpOnly cookies (sent automatically by browser)
    // Token removed from URL for security - URLs are logged in browser history,
    // server logs, proxy logs, and referer headers
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const host = window.location.host;
    const wsUrl = `${protocol}//${host}/ws`;

    try {
      const newSocket = new WebSocket(wsUrl);

      newSocket.onopen = () => {
        console.log("WebSocket connected");
        reconnectAttempts = 0;

        set({
          socket: newSocket,
          connected: true,
          connecting: false,
          error: null,
        });

        // On reconnect, trigger backfill for every channel we have a cursor for.
        // lastSeenByChannel is empty on the very first connect, so the size
        // check doubles as the "first connect" guard — no separate boolean needed.
        const { lastSeenByChannel } = get();
        if (lastSeenByChannel.size > 0 && backfillHandlers.size > 0) {
          // Snapshot the map so late mutations don't affect in-flight fetches.
          const snapshot = new Map(lastSeenByChannel);
          backfillHandlers.forEach((handler) => {
            handler(snapshot).catch((err) => {
              console.error("Backfill handler threw unexpectedly:", err);
            });
          });
        }
      };

      newSocket.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          const type = data.type as string;

          // Call registered handlers for this event type
          const typeHandlers = handlers.get(type);
          if (typeHandlers) {
            typeHandlers.forEach((handler) => {
              try {
                handler(data);
              } catch (err) {
                console.error(`Error in WebSocket handler for ${type}:`, err);
              }
            });
          }

          // Also call wildcard handlers
          const wildcardHandlers = handlers.get("*");
          if (wildcardHandlers) {
            wildcardHandlers.forEach((handler) => {
              try {
                handler(data);
              } catch (err) {
                console.error("Error in wildcard WebSocket handler:", err);
              }
            });
          }
        } catch (err) {
          console.error("Error parsing WebSocket message:", err);
        }
      };

      newSocket.onerror = (event) => {
        console.error("WebSocket error:", event);
        set({ error: "WebSocket connection error" });
      };

      newSocket.onclose = (event) => {
        console.log("WebSocket closed:", event.code, event.reason);
        set({ socket: null, connected: false, connecting: false });

        // Attempt reconnection if not a normal close
        // Auth handled via cookies, no token needed
        if (event.code !== 1000 && event.code !== 4001) {
          attemptReconnect();
        }
      };
    } catch (err) {
      console.error("Failed to create WebSocket:", err);
      set({
        connecting: false,
        error: "Failed to create WebSocket connection",
      });
    }
  },

  disconnect: () => {
    const { socket } = get();

    // Clear reconnection timeout
    if (reconnectTimeoutId) {
      clearTimeout(reconnectTimeoutId);
      reconnectTimeoutId = null;
    }
    reconnectAttempts = 0;

    if (socket) {
      socket.close(1000, "User initiated disconnect");
      set({ socket: null, connected: false, connecting: false });
    }
  },

  send: (event: unknown) => {
    const { socket, connected } = get();

    if (socket && connected) {
      try {
        socket.send(JSON.stringify(event));
        return true;
      } catch (err) {
        console.error("Error sending WebSocket message:", err);
        return false;
      }
    } else {
      console.warn("WebSocket not connected, cannot send message");
      return false;
    }
  },

  updateLastSeen: (channelId: string, messageId: string) => {
    set((state) => {
      if (state.lastSeenByChannel.get(channelId) === messageId) return state;
      return {
        lastSeenByChannel: new Map(state.lastSeenByChannel).set(
          channelId,
          messageId,
        ),
      };
    });
  },

  addHandler: (type: string, handler: EventHandler) => {
    if (!handlers.has(type)) {
      handlers.set(type, new Set());
    }
    handlers.get(type)!.add(handler);
  },

  removeHandler: (type: string, handler: EventHandler) => {
    handlers.get(type)?.delete(handler);
  },
}));

// Attempt to reconnect with exponential backoff
function attemptReconnect() {
  if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
    console.log("Max reconnection attempts reached");
    useWebSocketStore.setState({
      error: "Connection lost. Please refresh the page.",
    });
    return;
  }

  const delay = RECONNECT_BASE_DELAY * Math.pow(2, reconnectAttempts);
  reconnectAttempts++;

  console.log(
    `Reconnecting in ${delay}ms (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`,
  );

  reconnectTimeoutId = setTimeout(() => {
    // Auth handled via httpOnly cookies - browser sends them automatically
    useWebSocketStore.getState().connect();
  }, delay);
}

// Register a backfill handler to be called on every reconnect.
// Returns an unregister function for cleanup.
export function registerReconnectBackfill(
  handler: BackfillHandler,
): () => void {
  backfillHandlers.add(handler);
  return () => {
    backfillHandlers.delete(handler);
  };
}
