// Live streaming state management (F014)

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import { livekitService } from "../services/livekit";
import type {
  LiveStream,
  StreamViewer,
  StreamChatMessage,
  StreamQuality,
} from "@commune/types";
import {
  getCsrfToken,
  CSRF_HEADER_NAME,
  handleIfRateLimited,
} from "../lib/api";

// Stream events from WebSocket
interface StreamStartedEvent {
  type: "stream:started";
  stream: LiveStream;
}

interface StreamEndedEvent {
  type: "stream:ended";
  channelId: string;
  streamerId: string;
}

interface StreamViewerJoinedEvent {
  type: "stream:viewer_joined";
  channelId: string;
  viewer: StreamViewer;
  viewerCount: number;
}

interface StreamViewerLeftEvent {
  type: "stream:viewer_left";
  channelId: string;
  userId: string;
  viewerCount: number;
}

interface StreamChatEvent {
  type: "stream:chat";
  channelId: string;
  message: StreamChatMessage;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
type StreamEvent =
  | StreamStartedEvent
  | StreamEndedEvent
  | StreamViewerJoinedEvent
  | StreamViewerLeftEvent
  | StreamChatEvent;

interface StreamState {
  // Current stream info
  currentStream: LiveStream | null;
  currentChannelId: string | null;

  // User's role in stream
  isStreaming: boolean;
  isViewing: boolean;

  // Viewers and chat
  viewers: StreamViewer[];
  viewerCount: number;
  chatMessages: StreamChatMessage[];

  // UI state
  loading: boolean;
  error: string | null;
  chatInputVisible: boolean;

  // Actions
  startStream: (
    channelId: string,
    title?: string,
    quality?: StreamQuality,
  ) => Promise<void>;
  endStream: () => Promise<void>;
  joinStream: (channelId: string) => Promise<void>;
  leaveStream: () => Promise<void>;
  sendChatMessage: (content: string) => Promise<void>;
  toggleChatInput: () => void;

  // Event handlers
  handleStreamStarted: (data: StreamStartedEvent) => void;
  handleStreamEnded: (data: StreamEndedEvent) => void;
  handleViewerJoined: (data: StreamViewerJoinedEvent) => void;
  handleViewerLeft: (data: StreamViewerLeftEvent) => void;
  handleStreamChat: (data: StreamChatEvent) => void;

  // Utilities
  clearError: () => void;
  reset: () => void;
}

const MAX_CHAT_MESSAGES = 200;

export const useStreamStore = create<StreamState>((set, get) => ({
  currentStream: null,
  currentChannelId: null,
  isStreaming: false,
  isViewing: false,
  viewers: [],
  viewerCount: 0,
  chatMessages: [],
  loading: false,
  error: null,
  chatInputVisible: true,

  startStream: async (
    channelId: string,
    title?: string,
    quality: StreamQuality = "1080p30",
  ) => {
    set({ loading: true, error: null });

    try {
      const user = useAuthStore.getState().user;
      if (!user) {
        throw new Error("Not authenticated");
      }

      const csrfToken = getCsrfToken();
      const response = await fetch(`/api/v1/voice/${channelId}/stream/start`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify({ title, quality }),
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to start stream");
      }

      const data = await response.json();

      set({
        currentStream: data.stream,
        currentChannelId: channelId,
        isStreaming: true,
        isViewing: false,
        viewers: [],
        viewerCount: 0,
        chatMessages: [],
        loading: false,
      });

      // Enable LiveKit screen capture
      await livekitService.setScreenShareEnabled(true, { quality });
    } catch (error) {
      set({
        loading: false,
        error:
          error instanceof Error ? error.message : "Failed to start stream",
      });
    }
  },

  endStream: async () => {
    const { currentChannelId, isStreaming } = get();

    if (!isStreaming || !currentChannelId) {
      return;
    }

    set({ loading: true });

    try {
      const csrfToken = getCsrfToken();
      await fetch(`/api/v1/voice/${currentChannelId}/stream/end`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      // Disable LiveKit screen capture
      await livekitService.setScreenShareEnabled(false);
    } catch (error) {
      console.error("Error ending stream:", error);
    }

    set({
      currentStream: null,
      currentChannelId: null,
      isStreaming: false,
      viewers: [],
      viewerCount: 0,
      chatMessages: [],
      loading: false,
    });
  },

  joinStream: async (channelId: string) => {
    set({ loading: true, error: null });

    try {
      const user = useAuthStore.getState().user;
      if (!user) {
        throw new Error("Not authenticated");
      }

      const csrfToken = getCsrfToken();
      const response = await fetch(`/api/v1/voice/${channelId}/stream/join`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to join stream");
      }

      const data = await response.json();

      set({
        currentStream: data.stream,
        currentChannelId: channelId,
        isStreaming: false,
        isViewing: true,
        viewers: data.viewers,
        viewerCount: data.viewers.length,
        chatMessages: data.chat || [],
        loading: false,
      });
    } catch (error) {
      set({
        loading: false,
        error: error instanceof Error ? error.message : "Failed to join stream",
      });
    }
  },

  leaveStream: async () => {
    const { currentChannelId, isViewing } = get();

    if (!isViewing || !currentChannelId) {
      return;
    }

    set({ loading: true });

    try {
      const csrfToken = getCsrfToken();
      await fetch(`/api/v1/voice/${currentChannelId}/stream/leave`, {
        method: "POST",
        credentials: "include",
        headers: csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : undefined,
      });
    } catch (error) {
      console.error("Error leaving stream:", error);
    }

    set({
      currentStream: null,
      currentChannelId: null,
      isViewing: false,
      viewers: [],
      viewerCount: 0,
      chatMessages: [],
      loading: false,
    });
  },

  sendChatMessage: async (content: string) => {
    const { currentChannelId, isStreaming, isViewing } = get();

    if (!currentChannelId || (!isStreaming && !isViewing)) {
      return;
    }

    try {
      const user = useAuthStore.getState().user;
      if (!user) {
        throw new Error("Not authenticated");
      }

      const csrfToken = getCsrfToken();
      const response = await fetch(
        `/api/v1/voice/${currentChannelId}/stream/chat`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
          },
          credentials: "include",
          body: JSON.stringify({ content }),
        },
      );

      if (!response.ok) {
        await handleIfRateLimited(response);
        const error = await response.json();
        throw new Error(error.message || "Failed to send message");
      }

      // Message will be added via WebSocket event
    } catch (error) {
      set({
        error:
          error instanceof Error ? error.message : "Failed to send message",
      });
    }
  },

  toggleChatInput: () => {
    set((state) => ({ chatInputVisible: !state.chatInputVisible }));
  },

  // Event handlers
  handleStreamStarted: (data: StreamStartedEvent) => {
    const { currentChannelId, isStreaming } = get();

    // If we're the streamer, we already have the stream info
    if (isStreaming && currentChannelId === data.stream.channelId) {
      return;
    }

    // Update stream info for viewers in the same channel
    if (currentChannelId === data.stream.channelId) {
      set({ currentStream: data.stream });
    }
  },

  handleStreamEnded: (data: StreamEndedEvent) => {
    const { currentChannelId, isStreaming, isViewing } = get();
    const userId = useAuthStore.getState().user?.id;

    // If we're in this channel's stream
    if (currentChannelId === data.channelId) {
      // If we were the streamer, reset everything
      if (isStreaming && data.streamerId === userId) {
        set({
          currentStream: null,
          currentChannelId: null,
          isStreaming: false,
          viewers: [],
          viewerCount: 0,
          chatMessages: [],
        });
      }
      // If we were a viewer, reset viewing state
      else if (isViewing) {
        set({
          currentStream: null,
          currentChannelId: null,
          isViewing: false,
          viewers: [],
          viewerCount: 0,
          chatMessages: [],
        });
      }
    }
  },

  handleViewerJoined: (data: StreamViewerJoinedEvent) => {
    const { currentChannelId } = get();

    if (currentChannelId !== data.channelId) {
      return;
    }

    set((state) => ({
      viewers: [
        ...state.viewers.filter((v) => v.userId !== data.viewer.userId),
        data.viewer,
      ],
      viewerCount: data.viewerCount,
    }));
  },

  handleViewerLeft: (data: StreamViewerLeftEvent) => {
    const { currentChannelId } = get();

    if (currentChannelId !== data.channelId) {
      return;
    }

    set((state) => ({
      viewers: state.viewers.filter((v) => v.userId !== data.userId),
      viewerCount: data.viewerCount,
    }));
  },

  handleStreamChat: (data: StreamChatEvent) => {
    const { currentChannelId } = get();

    if (currentChannelId !== data.channelId) {
      return;
    }

    set((state) => {
      const newMessages = [...state.chatMessages, data.message];
      // Keep only the latest MAX_CHAT_MESSAGES
      if (newMessages.length > MAX_CHAT_MESSAGES) {
        return { chatMessages: newMessages.slice(-MAX_CHAT_MESSAGES) };
      }
      return { chatMessages: newMessages };
    });
  },

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      currentStream: null,
      currentChannelId: null,
      isStreaming: false,
      isViewing: false,
      viewers: [],
      viewerCount: 0,
      chatMessages: [],
      loading: false,
      error: null,
    }),
}));

/**
 * Setup stream event handlers on WebSocket
 * Call this when WebSocket connects, cleanup when disconnects
 */
export function setupStreamHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const store = useStreamStore.getState();

  const onStreamStarted = (data: unknown) => {
    const event = data as StreamStartedEvent;
    if (event.type === "stream:started") {
      store.handleStreamStarted(event);
    }
  };

  const onStreamEnded = (data: unknown) => {
    const event = data as StreamEndedEvent;
    if (event.type === "stream:ended") {
      store.handleStreamEnded(event);
    }
  };

  const onViewerJoined = (data: unknown) => {
    const event = data as StreamViewerJoinedEvent;
    if (event.type === "stream:viewer_joined") {
      store.handleViewerJoined(event);
    }
  };

  const onViewerLeft = (data: unknown) => {
    const event = data as StreamViewerLeftEvent;
    if (event.type === "stream:viewer_left") {
      store.handleViewerLeft(event);
    }
  };

  const onStreamChat = (data: unknown) => {
    const event = data as StreamChatEvent;
    if (event.type === "stream:chat") {
      store.handleStreamChat(event);
    }
  };

  addHandler("stream:started", onStreamStarted);
  addHandler("stream:ended", onStreamEnded);
  addHandler("stream:viewer_joined", onViewerJoined);
  addHandler("stream:viewer_left", onViewerLeft);
  addHandler("stream:chat", onStreamChat);

  return () => {
    removeHandler("stream:started", onStreamStarted);
    removeHandler("stream:ended", onStreamEnded);
    removeHandler("stream:viewer_joined", onViewerJoined);
    removeHandler("stream:viewer_left", onViewerLeft);
    removeHandler("stream:chat", onStreamChat);
  };
}
