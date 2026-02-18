// Threads store (F011)

import { create } from "zustand";
import { useWebSocketStore } from "./websocket";
import { useAuthStore } from "./auth";
import {
  getCsrfToken,
  CSRF_HEADER_NAME,
  handleIfRateLimited,
} from "../lib/api";
import type { User } from "@commune/types";
import type { MessageAuthor, Attachment, ReactionSummary } from "./messages";

const API_BASE = "/api/v1";

// Thread summary for display on parent messages
export interface ThreadSummary {
  id: string;
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyAuthor?: {
    id: string;
    username: string;
    avatarUrl: string | null;
  };
}

// Thread with preview for thread panel
export interface ThreadWithPreview {
  id: string;
  channelId: string;
  parentMessageId: string;
  name: string | null;
  creatorId: string;
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyAuthorId: string | null;
  archivedAt: string | null;
  createdAt: string;
  parentMessage: {
    id: string;
    content: string;
    author: {
      id: string;
      username: string;
      displayName: string | null;
      avatarUrl: string | null;
    };
  };
  lastReplyAuthor?: {
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  };
}

// Thread message type
export interface ThreadMessage {
  id: string;
  threadId: string;
  channelId: string;
  content: string;
  author: MessageAuthor;
  createdAt: string;
  editedAt: string | null;
  attachments?: Attachment[];
  reactions?: ReactionSummary[];
  // Optimistic update fields
  nonce?: string;
  pending?: boolean;
  error?: string;
}

interface ThreadsState {
  // Active thread being viewed
  activeThreadId: string | null;
  activeThread: ThreadWithPreview | null;

  // Thread messages (threadId -> messages)
  threadMessages: Map<string, ThreadMessage[]>;
  threadHasMore: Map<string, boolean>;
  threadLoading: Map<string, boolean>;

  // Thread summaries for messages (messageId -> summary)
  threadSummaries: Map<string, ThreadSummary>;
  // Track which message IDs have already been fetched for summaries
  fetchedMessageIds: Set<string>;

  // Actions
  openThread: (threadId: string) => Promise<void>;
  closeThread: () => void;
  createThread: (
    messageId: string,
    channelId: string,
    content: string,
    name?: string,
  ) => boolean;
  replyToThread: (threadId: string, content: string) => void;
  fetchThreadMessages: (threadId: string, before?: string) => Promise<void>;

  // WebSocket handlers
  handleThreadCreated: (data: {
    thread: ThreadWithPreview;
    firstReply: ThreadMessage;
  }) => void;
  handleThreadReply: (data: {
    threadId: string;
    channelId: string;
    parentMessageId: string;
    message: ThreadMessage;
    replyCount: number;
    nonce?: string;
  }) => void;
  handleThreadUpdated: (data: {
    threadId: string;
    channelId: string;
    parentMessageId: string;
    replyCount: number;
    lastReplyAt: string;
    lastReplyAuthorId: string;
  }) => void;
  handleThreadArchived: (data: {
    threadId: string;
    channelId: string;
    parentMessageId: string;
  }) => void;

  // Helpers
  setThreadSummary: (messageId: string, summary: ThreadSummary) => void;
  setThreadSummaries: (summaries: Record<string, ThreadSummary>) => void;
  getThreadSummary: (messageId: string) => ThreadSummary | undefined;
  fetchThreadSummaries: (messageIds: string[]) => Promise<void>;
}

// Helper to get current user from auth store
function getCurrentUser() {
  return useAuthStore.getState().user;
}

// Generate a unique nonce for optimistic updates
function generateNonce(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export const useThreadsStore = create<ThreadsState>((set, get) => ({
  activeThreadId: null,
  activeThread: null,
  threadMessages: new Map(),
  threadHasMore: new Map(),
  threadLoading: new Map(),
  threadSummaries: new Map(),
  fetchedMessageIds: new Set(),

  openThread: async (threadId: string) => {
    set({ activeThreadId: threadId });

    // Fetch thread details
    try {
      const response = await fetch(`${API_BASE}/threads/${threadId}`, {
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Failed to fetch thread");
      }

      const data = await response.json();
      set({ activeThread: data.thread });

      // Fetch thread messages
      await get().fetchThreadMessages(threadId);
    } catch (error) {
      console.error("Failed to open thread:", error);
    }
  },

  closeThread: () => {
    set({ activeThreadId: null, activeThread: null });
  },

  createThread: (
    messageId: string,
    channelId: string,
    content: string,
    name?: string,
  ) => {
    const nonce = generateNonce();
    const { send } = useWebSocketStore.getState();

    return send({
      type: "thread:create",
      messageId,
      content,
      name,
      nonce,
    });
  },

  replyToThread: (threadId: string, content: string) => {
    const nonce = generateNonce();
    const user = getCurrentUser() || ({} as User);
    const thread = get().activeThread;

    // Create optimistic message
    const optimisticMessage: ThreadMessage = {
      id: nonce,
      threadId,
      channelId: thread?.channelId || "",
      content,
      author: {
        id: user.id || "",
        username: user.username || "You",
        displayName: user.displayName || user.username || "You",
        avatarUrl: user.avatarUrl || null,
      },
      editedAt: null,
      createdAt: new Date().toISOString(),
      nonce,
      pending: true,
    };

    // Add optimistic message
    set((state) => {
      const threadMessages = new Map(state.threadMessages);
      const messages = threadMessages.get(threadId) || [];
      threadMessages.set(threadId, [...messages, optimisticMessage]);
      return { threadMessages };
    });

    // Send via WebSocket
    const { send } = useWebSocketStore.getState();
    send({
      type: "thread:reply",
      threadId,
      content,
      nonce,
    });
  },

  fetchThreadMessages: async (threadId: string, before?: string) => {
    // Set loading state
    set((state) => {
      const threadLoading = new Map(state.threadLoading);
      threadLoading.set(threadId, true);
      return { threadLoading };
    });

    try {
      const params = new URLSearchParams({ limit: "50" });
      if (before) params.set("before", before);

      const response = await fetch(
        `${API_BASE}/threads/${threadId}/messages?${params}`,
        { credentials: "include" },
      );

      if (!response.ok) {
        await handleIfRateLimited(response);
        throw new Error("Failed to fetch thread messages");
      }

      const data = await response.json();

      set((state) => {
        const threadMessages = new Map(state.threadMessages);
        const existing = threadMessages.get(threadId) || [];

        if (before) {
          // Prepend older messages
          threadMessages.set(threadId, [...data.messages, ...existing]);
        } else {
          // Replace with new messages
          threadMessages.set(threadId, data.messages);
        }

        const threadHasMore = new Map(state.threadHasMore);
        threadHasMore.set(threadId, data.hasMore);

        const threadLoading = new Map(state.threadLoading);
        threadLoading.set(threadId, false);

        return { threadMessages, threadHasMore, threadLoading };
      });
    } catch (error) {
      console.error("Failed to fetch thread messages:", error);
      set((state) => {
        const threadLoading = new Map(state.threadLoading);
        threadLoading.set(threadId, false);
        return { threadLoading };
      });
    }
  },

  handleThreadCreated: (data) => {
    const { thread, firstReply } = data;

    // Update thread summaries
    set((state) => {
      const threadSummaries = new Map(state.threadSummaries);
      threadSummaries.set(thread.parentMessageId, {
        id: thread.id,
        replyCount: thread.replyCount,
        lastReplyAt: thread.lastReplyAt,
        lastReplyAuthor: thread.lastReplyAuthor
          ? {
              id: thread.lastReplyAuthor.id,
              username: thread.lastReplyAuthor.username,
              avatarUrl: thread.lastReplyAuthor.avatarUrl,
            }
          : undefined,
      });

      // If this thread is currently open, add the first reply
      const threadMessages = new Map(state.threadMessages);
      if (state.activeThreadId === thread.id) {
        const messages = threadMessages.get(thread.id) || [];
        const exists = messages.some((m) => m.id === firstReply.id);
        if (!exists) {
          threadMessages.set(thread.id, [...messages, firstReply]);
        }
      }

      return {
        threadSummaries,
        threadMessages,
        activeThread:
          state.activeThreadId === thread.id ? thread : state.activeThread,
      };
    });
  },

  handleThreadReply: (data) => {
    const { threadId, parentMessageId, message, replyCount } = data;

    set((state) => {
      const threadMessages = new Map(state.threadMessages);
      const threadSummaries = new Map(state.threadSummaries);

      // Update thread messages if this thread is open
      if (state.activeThreadId === threadId) {
        const messages = threadMessages.get(threadId) || [];

        // Check for optimistic update by nonce (nonce is at event level, not on message)
        const nonceIdx = messages.findIndex(
          (m) => m.nonce && data.nonce && m.nonce === data.nonce,
        );
        if (nonceIdx !== -1) {
          // Replace optimistic message
          messages[nonceIdx] = { ...message, pending: false };
          threadMessages.set(threadId, [...messages]);
        } else {
          // Add new message if not a duplicate
          const exists = messages.some((m) => m.id === message.id);
          if (!exists) {
            threadMessages.set(threadId, [...messages, message]);
          }
        }
      }

      // Update thread summary
      const existingSummary = threadSummaries.get(parentMessageId);
      if (existingSummary) {
        threadSummaries.set(parentMessageId, {
          ...existingSummary,
          replyCount,
          lastReplyAt: message.createdAt,
          lastReplyAuthor: {
            id: message.author.id,
            username: message.author.username,
            avatarUrl: message.author.avatarUrl,
          },
        });
      }

      // Update active thread reply count
      const activeThread = state.activeThread;
      const updatedActiveThread =
        activeThread && activeThread.id === threadId
          ? { ...activeThread, replyCount }
          : activeThread;

      return {
        threadMessages,
        threadSummaries,
        activeThread: updatedActiveThread,
      };
    });
  },

  handleThreadUpdated: (data) => {
    const { parentMessageId, replyCount, lastReplyAt } = data;

    set((state) => {
      const threadSummaries = new Map(state.threadSummaries);
      const existingSummary = threadSummaries.get(parentMessageId);

      if (existingSummary) {
        threadSummaries.set(parentMessageId, {
          ...existingSummary,
          replyCount,
          lastReplyAt,
        });
      }

      return { threadSummaries };
    });
  },

  handleThreadArchived: (data) => {
    const { threadId, parentMessageId } = data;

    set((state) => {
      // Update active thread if it's the archived one
      const activeThread = state.activeThread;
      const updatedActiveThread =
        activeThread && activeThread.id === threadId
          ? { ...activeThread, archivedAt: new Date().toISOString() }
          : activeThread;

      // Update thread summary
      const threadSummaries = new Map(state.threadSummaries);
      const existingSummary = threadSummaries.get(parentMessageId);
      if (existingSummary) {
        // Keep the summary but mark as archived (summary doesn't have archivedAt, but we track it in activeThread)
      }

      return { activeThread: updatedActiveThread, threadSummaries };
    });
  },

  setThreadSummary: (messageId: string, summary: ThreadSummary) => {
    set((state) => {
      const threadSummaries = new Map(state.threadSummaries);
      threadSummaries.set(messageId, summary);
      return { threadSummaries };
    });
  },

  setThreadSummaries: (summaries: Record<string, ThreadSummary>) => {
    set((state) => {
      const threadSummaries = new Map(state.threadSummaries);
      for (const [messageId, summary] of Object.entries(summaries)) {
        threadSummaries.set(messageId, summary);
      }
      return { threadSummaries };
    });
  },

  getThreadSummary: (messageId: string) => {
    return get().threadSummaries.get(messageId);
  },

  fetchThreadSummaries: async (messageIds) => {
    if (messageIds.length === 0) return;

    // Filter out already-fetched IDs (deduplication)
    const { fetchedMessageIds } = get();
    const unfetchedIds = messageIds.filter((id) => !fetchedMessageIds.has(id));
    if (unfetchedIds.length === 0) return;

    // Mark as fetched immediately to prevent duplicate in-flight requests
    const newFetchedIds = new Set(fetchedMessageIds);
    for (const id of unfetchedIds) {
      newFetchedIds.add(id);
    }
    set({ fetchedMessageIds: newFetchedIds });

    // Chunk into batches of 100 (gateway limit)
    const BATCH_SIZE = 100;
    const batches: string[][] = [];
    for (let i = 0; i < unfetchedIds.length; i += BATCH_SIZE) {
      batches.push(unfetchedIds.slice(i, i + BATCH_SIZE));
    }

    try {
      const csrfToken = getCsrfToken();
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
      };

      const results = await Promise.all(
        batches.map((batch) =>
          fetch(`${API_BASE}/threads/summaries`, {
            method: "POST",
            headers,
            credentials: "include",
            body: JSON.stringify({ messageIds: batch }),
          }).then((res) => (res.ok ? res.json() : null)),
        ),
      );

      // Merge all batch results
      const allSummaries: Record<string, ThreadSummary> = {};
      for (const data of results) {
        if (data?.summaries) {
          Object.assign(allSummaries, data.summaries);
        }
      }
      if (Object.keys(allSummaries).length > 0) {
        get().setThreadSummaries(allSummaries);
      }
    } catch (error) {
      console.error("Failed to fetch thread summaries:", error);
    }
  },
}));

// Setup WebSocket event handlers for threads
export function setupThreadHandlers(): () => void {
  const { addHandler, removeHandler } = useWebSocketStore.getState();
  const {
    handleThreadCreated,
    handleThreadReply,
    handleThreadUpdated,
    handleThreadArchived,
  } = useThreadsStore.getState();

  const onThreadCreated = (data: unknown) =>
    handleThreadCreated(
      data as { thread: ThreadWithPreview; firstReply: ThreadMessage },
    );
  const onThreadReply = (data: unknown) =>
    handleThreadReply(
      data as {
        threadId: string;
        channelId: string;
        parentMessageId: string;
        message: ThreadMessage;
        replyCount: number;
        nonce?: string;
      },
    );
  const onThreadUpdated = (data: unknown) =>
    handleThreadUpdated(
      data as {
        threadId: string;
        channelId: string;
        parentMessageId: string;
        replyCount: number;
        lastReplyAt: string;
        lastReplyAuthorId: string;
      },
    );
  const onThreadArchived = (data: unknown) =>
    handleThreadArchived(
      data as { threadId: string; channelId: string; parentMessageId: string },
    );

  addHandler("thread:created", onThreadCreated);
  addHandler("thread:reply", onThreadReply);
  addHandler("thread:updated", onThreadUpdated);
  addHandler("thread:archived", onThreadArchived);

  return () => {
    removeHandler("thread:created", onThreadCreated);
    removeHandler("thread:reply", onThreadReply);
    removeHandler("thread:updated", onThreadUpdated);
    removeHandler("thread:archived", onThreadArchived);
  };
}
