// Agent status store (F042)
// Manages per-channel agent status entries with minimum display time logic

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";

// Agent status entry
export interface AgentStatusEntry {
  userId: string;
  username: string;
  text: string;
  color: string;
  receivedAt: number;
  displayUntil: number; // minimum time this status should be visible
}

// Minimum display time for agent statuses (prevents flashing)
const AGENT_STATUS_MIN_DISPLAY_MS = 500;

// Pending clear/change timeouts for agent statuses
// Key: `${channelId}:${userId}`
const agentStatusPendingTimers = new Map<
  string,
  ReturnType<typeof setTimeout>
>();

interface AgentStatusState {
  agentStatuses: Map<string, Map<string, AgentStatusEntry>>; // channelId -> userId -> status

  handleAgentStatusUpdate: (data: {
    channelId: string;
    userId: string;
    username: string;
    text: string;
    color: string;
  }) => void;

  // Cleanup all pending timers (called on unmount/cleanup)
  clearPendingTimers: () => void;
}

export const useAgentStatusStore = create<AgentStatusState>((set, get) => ({
  agentStatuses: new Map(),

  handleAgentStatusUpdate: (data) => {
    const { channelId, userId, username, text, color } = data;
    const timerKey = `${channelId}:${userId}`;

    // Cancel any pending delayed update for this user
    const pendingTimer = agentStatusPendingTimers.get(timerKey);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      agentStatusPendingTimers.delete(timerKey);
    }

    const applyUpdate = () => {
      set((state) => {
        const agentStatuses = new Map(state.agentStatuses);
        const channelStatuses = new Map(
          agentStatuses.get(channelId) || new Map(),
        );

        if (text === "") {
          // Clear status
          channelStatuses.delete(userId);
        } else {
          // Set status
          channelStatuses.set(userId, {
            userId,
            username,
            text,
            color,
            receivedAt: Date.now(),
            displayUntil: Date.now() + AGENT_STATUS_MIN_DISPLAY_MS,
          });
        }

        if (channelStatuses.size === 0) {
          agentStatuses.delete(channelId);
        } else {
          agentStatuses.set(channelId, channelStatuses);
        }

        return { agentStatuses };
      });
    };

    // Check if the current status needs minimum display time
    const currentStatus = get().agentStatuses.get(channelId)?.get(userId);

    if (currentStatus && currentStatus.displayUntil > Date.now()) {
      // Current status hasn't been displayed long enough — delay the update
      const delay = currentStatus.displayUntil - Date.now();
      const timer = setTimeout(applyUpdate, delay);
      agentStatusPendingTimers.set(timerKey, timer);
    } else {
      // No minimum display constraint — apply immediately
      applyUpdate();
    }
  },

  clearPendingTimers: () => {
    for (const timer of agentStatusPendingTimers.values()) {
      clearTimeout(timer);
    }
    agentStatusPendingTimers.clear();
  },
}));

// Staleness threshold for agent status entries (2 minutes)
export const AGENT_STATUS_STALE_THRESHOLD_MS = 120_000;

// Cleanup stale agent statuses from store
// Called periodically from the messages staleness interval
export function cleanupStaleAgentStatuses(now: number): void {
  const state = useAgentStatusStore.getState();
  let changed = false;
  const agentStatuses = new Map(state.agentStatuses);

  for (const [channelId, channelStatuses] of agentStatuses) {
    const updated = new Map(channelStatuses);
    for (const [userId, entry] of updated) {
      if (now - entry.receivedAt > AGENT_STATUS_STALE_THRESHOLD_MS) {
        updated.delete(userId);
        changed = true;
      }
    }
    if (updated.size === 0) {
      agentStatuses.delete(channelId);
    } else {
      agentStatuses.set(channelId, updated);
    }
  }

  if (changed) {
    useAgentStatusStore.setState({ agentStatuses });
  }
}

// WebSocket handler setup
export function setupAgentStatusHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const { handleAgentStatusUpdate } = useAgentStatusStore.getState();

  const onAgentStatusUpdate = (data: unknown) =>
    handleAgentStatusUpdate(
      data as {
        channelId: string;
        userId: string;
        username: string;
        text: string;
        color: string;
      },
    );

  addHandler("agent:status:update", onAgentStatusUpdate);

  return () => {
    removeHandler("agent:status:update", onAgentStatusUpdate);
    useAgentStatusStore.getState().clearPendingTimers();
  };
}
