// Presence state management (F008)

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import type {
  PresenceStatus,
  PresenceData,
  PresenceActivity,
} from "@commune/types";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";

// Presence event from WebSocket
interface PresenceUpdateEvent {
  type: "presence:update";
  userId: string;
  status: PresenceStatus;
  customStatus?: string;
  activity?: PresenceActivity;
}

interface PresenceState {
  // Local user's presence
  myStatus: PresenceStatus;
  myCustomStatus: string | null;

  // Other users' presence (userId -> PresenceData)
  userPresence: Map<string, PresenceData>;

  // Loading state
  loading: boolean;
  error: string | null;

  // Actions
  setStatus: (status: PresenceStatus) => Promise<void>;
  setCustomStatus: (text: string | null) => Promise<void>;
  fetchMyPresence: () => Promise<void>;
  fetchUsersPresence: (userIds: string[]) => Promise<void>;

  // WebSocket event handlers
  handlePresenceUpdate: (event: PresenceUpdateEvent) => void;

  // Getters
  getUserPresence: (userId: string) => PresenceData | null;
  isUserOnline: (userId: string) => boolean;

  clearError: () => void;
}

export const usePresenceStore = create<PresenceState>((set, get) => ({
  myStatus: "offline",
  myCustomStatus: null,
  userPresence: new Map(),
  loading: false,
  error: null,

  setStatus: async (status: PresenceStatus) => {
    set({ loading: true, error: null });

    try {
      // Send via WebSocket for immediate effect
      const { send, connected } = useWebSocketStore.getState();

      if (connected) {
        send({
          type: "presence:update",
          status,
          customStatus: get().myCustomStatus,
        });
      }

      // Also update via REST API for persistence
      const user = useAuthStore.getState().user;
      if (!user) {
        throw new Error("Not authenticated");
      }

      const csrfToken = getCsrfToken();
      const response = await fetch("/api/v1/users/@me/presence", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ status }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update status");
      }

      set({ myStatus: status, loading: false });
    } catch (err) {
      set({
        error: err instanceof Error ? err.message : "Failed to update status",
        loading: false,
      });
    }
  },

  setCustomStatus: async (text: string | null) => {
    set({ loading: true, error: null });

    try {
      const user = useAuthStore.getState().user;
      if (!user) {
        throw new Error("Not authenticated");
      }

      const csrfToken = getCsrfToken();
      const response = await fetch("/api/v1/users/@me/presence", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ customStatus: text }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to update custom status");
      }

      set({ myCustomStatus: text, loading: false });

      // Broadcast via WebSocket
      const { send, connected } = useWebSocketStore.getState();
      if (connected) {
        send({
          type: "presence:update",
          status: get().myStatus,
          customStatus: text,
        });
      }
    } catch (err) {
      set({
        error:
          err instanceof Error ? err.message : "Failed to update custom status",
        loading: false,
      });
    }
  },

  fetchMyPresence: async () => {
    try {
      const user = useAuthStore.getState().user;
      if (!user) return;

      const response = await fetch("/api/v1/users/@me/presence", {
        credentials: "include",
      });

      if (response.ok) {
        const data = await response.json();
        set({
          myStatus: data.status || "offline",
          myCustomStatus: data.customStatus || null,
        });
      }
    } catch (err) {
      console.error("Failed to fetch presence:", err);
    }
  },

  fetchUsersPresence: async (userIds: string[]) => {
    if (userIds.length === 0) return;

    try {
      const user = useAuthStore.getState().user;
      if (!user) return;

      const csrfToken = getCsrfToken();
      const response = await fetch("/api/v1/users/presence/batch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ userIds }),
      });

      if (response.ok) {
        const data = await response.json();
        const { userPresence } = get();
        const newPresence = new Map(userPresence);

        for (const [userId, presence] of Object.entries(data)) {
          newPresence.set(userId, presence as PresenceData);
        }

        set({ userPresence: newPresence });
      }
    } catch (err) {
      console.error("Failed to fetch users presence:", err);
    }
  },

  handlePresenceUpdate: (event: PresenceUpdateEvent) => {
    const { userId, status, customStatus, activity } = event;
    const currentUser = useAuthStore.getState().user;

    // Update own presence state if it's us
    if (currentUser && userId === currentUser.id) {
      set({
        myStatus: status,
        myCustomStatus: customStatus ?? null,
      });
    }

    // Always update userPresence map (including self, so member counts are accurate)
    const { userPresence } = get();
    const newPresence = new Map(userPresence);
    newPresence.set(userId, {
      status,
      customStatus,
      lastSeen: Date.now(),
      activity,
    });
    set({ userPresence: newPresence });
  },

  getUserPresence: (userId: string) => {
    return get().userPresence.get(userId) || null;
  },

  isUserOnline: (userId: string) => {
    const presence = get().userPresence.get(userId);
    return (
      presence?.status === "online" ||
      presence?.status === "idle" ||
      presence?.status === "dnd"
    );
  },

  clearError: () => set({ error: null }),
}));

/**
 * Format a presence status for display
 */
export function formatPresenceStatus(status: PresenceStatus): string {
  switch (status) {
    case "online":
      return "Online";
    case "idle":
      return "Idle";
    case "dnd":
      return "Do Not Disturb";
    case "offline":
    default:
      return "Offline";
  }
}

/**
 * Format user presence with activity for tooltip display
 * Example: "Online · In #general voice"
 */
export function formatPresenceTooltip(
  status: PresenceStatus,
  customStatus?: string | null,
  activity?: PresenceActivity | null,
): string {
  const parts: string[] = [formatPresenceStatus(status)];

  if (activity?.details) {
    parts.push(activity.details);
  }

  if (customStatus) {
    parts.push(customStatus);
  }

  return parts.join(" · ");
}

/**
 * Format "last seen" timestamp
 */
export function formatLastSeen(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;

  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (seconds < 60) {
    return "Just now";
  } else if (minutes < 60) {
    return `${minutes}m ago`;
  } else if (hours < 24) {
    return `${hours}h ago`;
  } else if (days === 1) {
    return "Yesterday";
  } else if (days < 7) {
    return `${days}d ago`;
  } else {
    const date = new Date(timestamp);
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
}

/**
 * Setup WebSocket event handlers for presence
 * Call this when WebSocket connects
 */
export function setupPresenceHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = usePresenceStore.getState();

  const onPresenceUpdate = (data: unknown) => {
    const event = data as PresenceUpdateEvent;
    if (event.type === "presence:update") {
      store.handlePresenceUpdate(event);
    }
  };

  addHandler("presence:update", onPresenceUpdate);

  // Fetch initial presence
  store.fetchMyPresence();

  // Return cleanup function
  return () => {
    removeHandler("presence:update", onPresenceUpdate);
  };
}
