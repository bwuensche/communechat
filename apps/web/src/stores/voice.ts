// Voice room state management (F006)

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import { livekitService } from "../services/livekit";
import { playVoiceConnectedSound } from "../hooks/useAudioNotifications";
import { getCsrfToken, CSRF_HEADER_NAME } from "../lib/api";

// Local volume preferences storage key
const VOLUME_STORAGE_KEY = "commune:memberVolumes";
const MUTED_STORAGE_KEY = "commune:locallyMutedUsers";

// Helper to load persisted volume preferences
function loadVolumePreferences(): Map<string, number> {
  try {
    const stored = localStorage.getItem(VOLUME_STORAGE_KEY);
    if (stored) {
      return new Map(JSON.parse(stored));
    }
  } catch (e) {
    console.warn("Failed to load volume preferences:", e);
  }
  return new Map();
}

// Helper to save volume preferences
function saveVolumePreferences(volumes: Map<string, number>): void {
  try {
    localStorage.setItem(
      VOLUME_STORAGE_KEY,
      JSON.stringify(Array.from(volumes.entries())),
    );
  } catch (e) {
    console.warn("Failed to save volume preferences:", e);
  }
}

// Helper to load locally muted users
function loadLocallyMutedUsers(): Set<string> {
  try {
    const stored = localStorage.getItem(MUTED_STORAGE_KEY);
    if (stored) {
      return new Set(JSON.parse(stored));
    }
  } catch (e) {
    console.warn("Failed to load locally muted users:", e);
  }
  return new Set();
}

// Helper to save locally muted users
function saveLocallyMutedUsers(muted: Set<string>): void {
  try {
    localStorage.setItem(MUTED_STORAGE_KEY, JSON.stringify(Array.from(muted)));
  } catch (e) {
    console.warn("Failed to save locally muted users:", e);
  }
}

// Voice participant from server
export interface VoiceParticipant {
  userId: string;
  username: string;
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
  speaking: boolean;
  joinedAt: number;
}

// Voice events from WebSocket
interface VoiceJoinEvent {
  type: "voice:join";
  channelId: string;
  userId: string;
  username: string;
  state: {
    muted: boolean;
    deafened: boolean;
    streaming: boolean;
    speaking: boolean;
  };
}

interface VoiceLeaveEvent {
  type: "voice:leave";
  channelId: string;
  userId: string;
}

interface VoiceStateUpdateEvent {
  type: "voice:state_update";
  channelId: string;
  userId: string;
  state: {
    muted?: boolean;
    deafened?: boolean;
    streaming?: boolean;
    speaking?: boolean;
  };
}

// Screen share quality type (F007)
export type ScreenShareQuality =
  | "720p30"
  | "1080p30"
  | "1080p60"
  | "1440p30"
  | "1440p60";

interface VoiceState {
  // Current voice connection
  currentChannelId: string | null;
  connecting: boolean;
  connected: boolean;
  error: string | null;

  // Participants per channel
  participants: Map<string, Map<string, VoiceParticipant>>;

  // Local audio state
  localMuted: boolean;
  localDeafened: boolean;
  pushToTalkEnabled: boolean;
  pushToTalkActive: boolean;

  // LiveKit state (will hold room reference when implemented)
  livekitToken: string | null;
  livekitUrl: string | null;

  // Screen share state (F007)
  isScreenSharing: boolean;
  screenShareError: string | null;
  currentScreenSharer: string | null; // userId of person sharing in current channel

  // Per-member volume control state (local only)
  memberVolumes: Map<string, number>; // userId -> volume (0-100)
  locallyMutedUsers: Set<string>; // userIds that are locally muted

  // Actions
  joinChannel: (channelId: string) => Promise<void>;
  leaveChannel: () => Promise<void>;
  toggleMute: () => void;
  toggleDeafen: () => void;
  togglePushToTalk: () => void;
  setPushToTalkActive: (active: boolean) => void;

  // Screen share actions (F007)
  startScreenShare: (quality?: ScreenShareQuality) => Promise<void>;
  stopScreenShare: () => Promise<void>;
  clearScreenShareError: () => void;

  // Per-member volume control actions
  setMemberVolume: (userId: string, volume: number) => void;
  getMemberVolume: (userId: string) => number;
  toggleLocalMute: (userId: string) => void;
  isLocallyMuted: (userId: string) => boolean;

  // Fetch existing voice state for a channel
  fetchChannelState: (channelId: string) => Promise<void>;

  // WebSocket event handlers
  handleVoiceJoin: (data: VoiceJoinEvent) => void;
  handleVoiceLeave: (data: VoiceLeaveEvent) => void;
  handleVoiceStateUpdate: (data: VoiceStateUpdateEvent) => void;

  // Getters
  getChannelParticipants: (channelId: string) => VoiceParticipant[];
  clearError: () => void;
}

export const useVoiceStore = create<VoiceState>((set, get) => ({
  currentChannelId: null,
  connecting: false,
  connected: false,
  error: null,
  participants: new Map(),
  localMuted: false,
  localDeafened: false,
  pushToTalkEnabled: false,
  pushToTalkActive: false,
  livekitToken: null,
  livekitUrl: null,

  // Screen share state (F007)
  isScreenSharing: false,
  screenShareError: null,
  currentScreenSharer: null,

  // Per-member volume control state (initialized from localStorage)
  memberVolumes: loadVolumePreferences(),
  locallyMutedUsers: loadLocallyMutedUsers(),

  joinChannel: async (channelId: string) => {
    const { connected, currentChannelId } = get();

    // Already connected to this channel
    if (connected && currentChannelId === channelId) {
      return;
    }

    // Disconnect from current channel first if switching
    if (connected && currentChannelId) {
      await get().leaveChannel();
    }

    set({ connecting: true, error: null });

    try {
      const user = useAuthStore.getState().user;
      if (!user) {
        throw new Error("Not authenticated");
      }

      const csrfToken = getCsrfToken();
      const response = await fetch(`/api/v1/voice/${channelId}/join`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to join voice channel");
      }

      const data = await response.json();

      // Initialize participants for this channel
      const participantsMap = new Map<string, VoiceParticipant>();
      for (const p of data.participants as VoiceParticipant[]) {
        participantsMap.set(p.userId, p);
      }

      set((state) => {
        const newParticipants = new Map(state.participants);
        newParticipants.set(channelId, participantsMap);
        return {
          currentChannelId: channelId,
          connecting: false,
          connected: true,
          livekitToken: data.token,
          livekitUrl: data.url,
          participants: newParticipants,
        };
      });

      // Connect to LiveKit with token
      await livekitService.connect(data.url, data.token, {
        onSpeakingChanged: (participantId: string, speaking: boolean) => {
          // Send speaking state update via WebSocket
          const { send } = useWebSocketStore.getState();
          if (get().currentChannelId === channelId) {
            send({
              type: "voice:state_update",
              channelId,
              userId: participantId,
              state: { speaking },
            });
          }
        },
        onTrackSubscribed: (track, participantId) => {
          // Optimistically update UI when screen share tracks arrive
          if (track.source === "screen_share") {
            console.log(
              `[Voice] Screen share track received from ${participantId}, updating UI optimistically (timestamp: ${Date.now()})`,
            );

            set((state) => {
              const channelParticipants = state.participants.get(channelId);
              if (!channelParticipants) {
                console.warn(
                  `[Voice] Cannot update streaming state - channel ${channelId} not found in participants map`,
                );
                return state;
              }

              const participant = channelParticipants.get(participantId);
              if (!participant) {
                console.warn(
                  `[Voice] Cannot update streaming state - participant ${participantId} not found in channel`,
                );
                return state;
              }

              const updatedParticipant = { ...participant, streaming: true };
              const updatedParticipants = new Map(channelParticipants);
              updatedParticipants.set(participantId, updatedParticipant);

              const newParticipants = new Map(state.participants);
              newParticipants.set(channelId, updatedParticipants);

              return {
                participants: newParticipants,
                currentScreenSharer: participantId,
              };
            });
          }
        },
        onTrackUnsubscribed: (track, participantId) => {
          // Clean up when screen share tracks are removed
          if (track.source === "screen_share") {
            console.log(
              `[Voice] Screen share track removed from ${participantId}, updating UI (timestamp: ${Date.now()})`,
            );

            set((state) => {
              const channelParticipants = state.participants.get(channelId);
              if (!channelParticipants) return state;

              const participant = channelParticipants.get(participantId);
              if (!participant) return state;

              const updatedParticipant = { ...participant, streaming: false };
              const updatedParticipants = new Map(channelParticipants);
              updatedParticipants.set(participantId, updatedParticipant);

              const newParticipants = new Map(state.participants);
              newParticipants.set(channelId, updatedParticipants);

              const updates: Partial<VoiceState> = {
                participants: newParticipants,
              };

              // Clear currentScreenSharer if this user was sharing
              if (state.currentScreenSharer === participantId) {
                updates.currentScreenSharer = null;
              }

              return updates;
            });
          }
        },
        onError: (error: Error) => {
          console.error("LiveKit error:", error);
          set({ error: error.message });
        },
      });

      // Apply initial mute state if needed
      const { localMuted } = get();
      if (localMuted) {
        await livekitService.setMicrophoneEnabled(false);
      }

      // F018: Play voice connected sound
      playVoiceConnectedSound();
    } catch (error) {
      set({
        connecting: false,
        error:
          error instanceof Error
            ? error.message
            : "Failed to join voice channel",
      });
    }
  },

  leaveChannel: async () => {
    const { currentChannelId, connected, isScreenSharing } = get();

    if (!connected || !currentChannelId) {
      return;
    }

    // Stop screen share first if active (F007)
    if (isScreenSharing) {
      await get().stopScreenShare();
    }

    try {
      const csrfToken = getCsrfToken();
      await fetch(`/api/v1/voice/${currentChannelId}/leave`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });
    } catch (error) {
      console.error("Error leaving voice channel:", error);
    }

    // Disconnect from LiveKit
    await livekitService.disconnect();

    set({
      currentChannelId: null,
      connected: false,
      livekitToken: null,
      livekitUrl: null,
      isScreenSharing: false,
      currentScreenSharer: null,
    });
  },

  toggleMute: () => {
    const { localMuted, currentChannelId, connected } = get();

    if (!connected || !currentChannelId) {
      return;
    }

    const newMuted = !localMuted;
    set({ localMuted: newMuted });

    // Send state update via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "voice:mute",
      channelId: currentChannelId,
      muted: newMuted,
    });

    // Update LiveKit local participant mute state
    livekitService.setMicrophoneEnabled(!newMuted).catch((error) => {
      console.error("Failed to update microphone state:", error);
      // Revert state on error
      set({ localMuted: !newMuted });
    });
  },

  toggleDeafen: () => {
    const { localDeafened, currentChannelId, connected } = get();

    if (!connected || !currentChannelId) {
      return;
    }

    const newDeafened = !localDeafened;
    set({ localDeafened: newDeafened });

    // Deafening also mutes
    if (newDeafened) {
      set({ localMuted: true });
    }

    // Send state update via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "voice:deafen",
      channelId: currentChannelId,
      deafened: newDeafened,
    });
  },

  togglePushToTalk: () => {
    set((state) => ({ pushToTalkEnabled: !state.pushToTalkEnabled }));
  },

  setPushToTalkActive: (active: boolean) => {
    const { pushToTalkEnabled, connected } = get();

    if (!pushToTalkEnabled || !connected) {
      return;
    }

    set({ pushToTalkActive: active });

    // Enable/disable microphone based on PTT state
    livekitService.setMicrophoneEnabled(active).catch((error) => {
      console.error("Failed to update microphone for PTT:", error);
    });
  },

  // Screen share actions (F007)
  startScreenShare: async (quality: ScreenShareQuality = "1080p30") => {
    const { currentChannelId, connected } = get();

    if (!connected || !currentChannelId) {
      return;
    }

    set({ screenShareError: null });

    try {
      const user = useAuthStore.getState().user;
      if (!user) {
        throw new Error("Not authenticated");
      }

      const csrfToken = getCsrfToken();
      const response = await fetch(
        `/api/v1/voice/${currentChannelId}/screen/start`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ quality }),
        },
      );

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.message || "Failed to start screen share");
      }

      set({ isScreenSharing: true, screenShareError: null });

      // Call LiveKit to actually enable screen share
      await livekitService.setScreenShareEnabled(true, { quality });
    } catch (error) {
      set({
        screenShareError:
          error instanceof Error
            ? error.message
            : "Failed to start screen share",
      });
    }
  },

  stopScreenShare: async () => {
    const { currentChannelId, connected, isScreenSharing } = get();

    if (!connected || !currentChannelId || !isScreenSharing) {
      return;
    }

    try {
      const csrfToken = getCsrfToken();
      await fetch(`/api/v1/voice/${currentChannelId}/screen/stop`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      // Call LiveKit to disable screen share
      await livekitService.setScreenShareEnabled(false);
    } catch (error) {
      console.error("Error stopping screen share:", error);
    }

    set({ isScreenSharing: false });
  },

  clearScreenShareError: () => set({ screenShareError: null }),

  // Per-member volume control actions
  setMemberVolume: (userId: string, volume: number) => {
    const clamped = Math.max(0, Math.min(100, volume));
    set((state) => {
      const newVolumes = new Map(state.memberVolumes);
      newVolumes.set(userId, clamped);
      saveVolumePreferences(newVolumes);

      // Apply volume to LiveKit participant
      livekitService.setParticipantVolume(userId, clamped);

      return { memberVolumes: newVolumes };
    });
  },

  getMemberVolume: (userId: string) => {
    const volume = get().memberVolumes.get(userId);
    return volume !== undefined ? volume : 100; // Default to 100%
  },

  toggleLocalMute: (userId: string) => {
    set((state) => {
      const newMuted = new Set(state.locallyMutedUsers);
      const newVolumes = new Map(state.memberVolumes);

      if (newMuted.has(userId)) {
        // Unmute: remove from set and restore previous volume
        newMuted.delete(userId);
        const previousVolume = newVolumes.get(userId) ?? 100;
        livekitService.setParticipantVolume(userId, previousVolume);
      } else {
        // Mute: add to set and set volume to 0
        newMuted.add(userId);
        livekitService.setParticipantVolume(userId, 0);
      }

      saveLocallyMutedUsers(newMuted);
      return { locallyMutedUsers: newMuted };
    });
  },

  isLocallyMuted: (userId: string) => {
    return get().locallyMutedUsers.has(userId);
  },

  fetchChannelState: async (channelId: string) => {
    try {
      const response = await fetch(`/api/v1/voice/${channelId}/state`, {
        credentials: "include",
      });
      if (!response.ok) return;
      const data = await response.json();
      const participantsMap = new Map<string, VoiceParticipant>();
      for (const p of data.participants as VoiceParticipant[]) {
        participantsMap.set(p.userId, p);
      }
      if (participantsMap.size > 0) {
        set((state) => {
          const newParticipants = new Map(state.participants);
          newParticipants.set(channelId, participantsMap);
          return { participants: newParticipants };
        });
      }
    } catch {
      // Silently fail — voice state is non-critical
    }
  },

  handleVoiceJoin: (data: VoiceJoinEvent) => {
    set((state) => {
      const channelParticipants =
        state.participants.get(data.channelId) || new Map();
      const updatedParticipants = new Map(channelParticipants);

      updatedParticipants.set(data.userId, {
        userId: data.userId,
        username: data.username,
        muted: data.state.muted,
        deafened: data.state.deafened,
        streaming: data.state.streaming,
        speaking: data.state.speaking,
        joinedAt: Date.now(),
      });

      const newParticipants = new Map(state.participants);
      newParticipants.set(data.channelId, updatedParticipants);

      return { participants: newParticipants };
    });
  },

  handleVoiceLeave: (data: VoiceLeaveEvent) => {
    set((state) => {
      const channelParticipants = state.participants.get(data.channelId);
      if (!channelParticipants) return state;

      const updatedParticipants = new Map(channelParticipants);
      updatedParticipants.delete(data.userId);

      const newParticipants = new Map(state.participants);
      newParticipants.set(data.channelId, updatedParticipants);

      // Clear currentScreenSharer if this user was sharing (F007)
      const updates: Partial<VoiceState> = { participants: newParticipants };
      if (state.currentScreenSharer === data.userId) {
        updates.currentScreenSharer = null;
      }

      return updates;
    });
  },

  handleVoiceStateUpdate: (data: VoiceStateUpdateEvent) => {
    console.log(
      `[Voice] State update received: {userId: ${data.userId}, state: ${JSON.stringify(data.state)}, timestamp: ${Date.now()}}`,
    );

    set((state) => {
      const channelParticipants = state.participants.get(data.channelId);
      if (!channelParticipants) return state;

      const participant = channelParticipants.get(data.userId);
      if (!participant) return state;

      const updatedParticipant = {
        ...participant,
        ...(data.state.muted !== undefined && { muted: data.state.muted }),
        ...(data.state.deafened !== undefined && {
          deafened: data.state.deafened,
        }),
        ...(data.state.streaming !== undefined && {
          streaming: data.state.streaming,
        }),
        ...(data.state.speaking !== undefined && {
          speaking: data.state.speaking,
        }),
      };

      const updatedParticipants = new Map(channelParticipants);
      updatedParticipants.set(data.userId, updatedParticipant);

      const newParticipants = new Map(state.participants);
      newParticipants.set(data.channelId, updatedParticipants);

      // Track currentScreenSharer (F007)
      const updates: Partial<VoiceState> = { participants: newParticipants };
      if (
        data.state.streaming !== undefined &&
        data.channelId === state.currentChannelId
      ) {
        if (data.state.streaming) {
          updates.currentScreenSharer = data.userId;
        } else if (state.currentScreenSharer === data.userId) {
          updates.currentScreenSharer = null;
        }
      }

      return updates;
    });
  },

  getChannelParticipants: (channelId: string) => {
    const channelParticipants = get().participants.get(channelId);
    if (!channelParticipants) return [];
    return Array.from(channelParticipants.values());
  },

  clearError: () => set({ error: null }),
}));

/**
 * Setup voice event handlers on WebSocket
 * Call this when WebSocket connects, cleanup when disconnects
 */
export function setupVoiceHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useVoiceStore.getState();

  const onVoiceJoin = (data: unknown) => {
    const event = data as VoiceJoinEvent;
    if (event.type === "voice:join") {
      store.handleVoiceJoin(event);
    }
  };

  const onVoiceLeave = (data: unknown) => {
    const event = data as VoiceLeaveEvent;
    if (event.type === "voice:leave") {
      store.handleVoiceLeave(event);
    }
  };

  const onVoiceStateUpdate = (data: unknown) => {
    const event = data as VoiceStateUpdateEvent;
    if (event.type === "voice:state_update") {
      store.handleVoiceStateUpdate(event);
    }
  };

  addHandler("voice:join", onVoiceJoin);
  addHandler("voice:leave", onVoiceLeave);
  addHandler("voice:state_update", onVoiceStateUpdate);

  return () => {
    removeHandler("voice:join", onVoiceJoin);
    removeHandler("voice:leave", onVoiceLeave);
    removeHandler("voice:state_update", onVoiceStateUpdate);
  };
}
