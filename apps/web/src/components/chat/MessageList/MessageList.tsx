// MessageList component with infinite scroll (F004c)
// F035: Added unread separator support

import { useEffect, useRef, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useMessagesStore } from "../../../stores/messages";
import { usePinStore } from "../../../stores/pins";
import { useThreadsStore } from "../../../stores/threads";
import { MessageItem } from "../MessageItem/MessageItem";
import { PinnedMessageBanner } from "../PinnedMessageBanner/PinnedMessageBanner";
import { UnreadSeparator } from "../UnreadSeparator/UnreadSeparator";
import styles from "./MessageList.module.css";
import type { Message } from "../../../stores/messages";

/**
 * Get the oldest server-confirmed message for pagination.
 * Filters out pending (optimistic) messages that have nonce IDs instead of UUIDs.
 */
export function getOldestServerMessage(
  messages: Message[],
): Message | undefined {
  return messages.find((m) => !m.pending);
}

/**
 * Get IDs of all server-confirmed messages.
 * Filters out pending (optimistic) messages that have nonce IDs instead of UUIDs.
 * Used for API calls that require valid UUID message IDs.
 */
export function getServerConfirmedMessageIds(messages: Message[]): string[] {
  return messages.filter((m) => !m.pending).map((m) => m.id);
}

interface MessageListProps {
  channelId: string;
  currentUserId: string;
  canManageMessages?: boolean; // F016: Permission to pin/unpin messages
}

export function MessageList({
  channelId,
  currentUserId,
  canManageMessages,
}: MessageListProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const unreadSeparatorRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);
  const prevMessagesLengthRef = useRef(0);
  const hasScrolledToUnreadRef = useRef(false);
  const prevChannelIdRef = useRef<string | null>(null);

  const {
    messages: allMessages,
    fetchMessages,
    hasMore,
    loading,
    editingMessageId,
    firstUnreadMessageId,
    markChannelAsRead,
    clearFirstUnreadMessage,
  } = useMessagesStore(
    useShallow((s) => ({
      messages: s.messages,
      fetchMessages: s.fetchMessages,
      hasMore: s.hasMore,
      loading: s.loading,
      editingMessageId: s.editingMessageId,
      firstUnreadMessageId: s.firstUnreadMessageId,
      markChannelAsRead: s.markChannelAsRead,
      clearFirstUnreadMessage: s.clearFirstUnreadMessage,
    })),
  );

  const { fetchPinnedMessages } = usePinStore();

  const messages = allMessages.get(channelId) || [];
  const isLoading = loading.get(channelId) || false;
  const hasMoreMessages = hasMore.get(channelId) ?? true;
  const firstUnreadId = firstUnreadMessageId.get(channelId);

  // F035: Mark previous channel as read when switching channels
  useEffect(() => {
    const prevChannelId = prevChannelIdRef.current;
    if (prevChannelId && prevChannelId !== channelId) {
      // Mark the previous channel as read
      markChannelAsRead(prevChannelId);
      // Reset scroll state for new channel
      hasScrolledToUnreadRef.current = false;
      prevMessagesLengthRef.current = 0;
      isAtBottomRef.current = true;
    }
    prevChannelIdRef.current = channelId;
  }, [channelId, markChannelAsRead]);

  // F035: Mark channel as read on unmount
  useEffect(() => {
    return () => {
      const currentChannelId = prevChannelIdRef.current;
      if (currentChannelId) {
        markChannelAsRead(currentChannelId);
      }
    };
  }, [markChannelAsRead]);

  // Fetch initial messages
  useEffect(() => {
    fetchMessages(channelId);
    // Reset scroll state when fetching new channel
    hasScrolledToUnreadRef.current = false;
  }, [channelId, fetchMessages]);

  // Fetch pinned messages for banner (F016)
  useEffect(() => {
    fetchPinnedMessages(channelId);
  }, [channelId, fetchPinnedMessages]);

  // Fetch thread summaries for loaded messages (F011)
  // Only include server-confirmed messages (filter out pending/optimistic messages with nonce IDs)
  const { fetchThreadSummaries } = useThreadsStore();
  useEffect(() => {
    const messageIds = getServerConfirmedMessageIds(messages);
    if (messageIds.length > 0) {
      fetchThreadSummaries(messageIds);
    }
  }, [channelId, messages.length, fetchThreadSummaries]);

  // Track scroll position
  const handleScroll = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;

    const { scrollTop, scrollHeight, clientHeight } = container;
    // Consider "at bottom" if within 100px of bottom
    isAtBottomRef.current = scrollHeight - scrollTop - clientHeight < 100;
  }, []);

  // Scroll to bottom when new messages arrive (if user was at bottom)
  useEffect(() => {
    if (
      messages.length > prevMessagesLengthRef.current &&
      isAtBottomRef.current
    ) {
      // Defer scroll to next frame so the DOM has settled after layout changes
      // (e.g., composer textarea shrinking after send). Using scrollTop directly
      // avoids smooth-scroll animations being interrupted by layout shifts.
      requestAnimationFrame(() => {
        const container = containerRef.current;
        if (container) {
          container.scrollTop = container.scrollHeight;
        }
      });
    }
    prevMessagesLengthRef.current = messages.length;
  }, [messages.length]);

  // Streaming-aware auto-scroll: when a streaming message's content updates,
  // scroll to bottom if user was at bottom
  const lastMessage = messages[messages.length - 1];
  const streamingContentKey = lastMessage?.streaming
    ? lastMessage.content.length
    : 0;
  useEffect(() => {
    if (lastMessage?.streaming && isAtBottomRef.current) {
      requestAnimationFrame(() => {
        const container = containerRef.current;
        if (container) {
          container.scrollTop = container.scrollHeight;
        }
      });
    }
  }, [streamingContentKey, lastMessage?.streaming]);

  // Auto-scroll when reactions change on the last message (if user was at bottom)
  const lastMessageReactionKey = lastMessage?.reactions
    ? lastMessage.reactions.map((r) => `${r.emoji}:${r.count}`).join(",")
    : "";
  useEffect(() => {
    if (lastMessageReactionKey && isAtBottomRef.current) {
      requestAnimationFrame(() => {
        const container = containerRef.current;
        if (container) {
          container.scrollTop = container.scrollHeight;
        }
      });
    }
  }, [lastMessageReactionKey]);

  // F035: Initial scroll - to unread separator if exists, otherwise to bottom
  useEffect(() => {
    if (messages.length > 0 && !hasScrolledToUnreadRef.current) {
      hasScrolledToUnreadRef.current = true;

      // Give the DOM time to render the separator
      requestAnimationFrame(() => {
        if (firstUnreadId && unreadSeparatorRef.current) {
          // Scroll to the unread separator
          unreadSeparatorRef.current.scrollIntoView({ block: "center" });
        } else {
          // No unread messages, scroll to bottom
          bottomRef.current?.scrollIntoView();
        }
      });
    }
  }, [messages.length, firstUnreadId]);

  // Infinite scroll - load more when scrolling to top
  useEffect(() => {
    const sentinel = topSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && hasMoreMessages && !isLoading) {
          const oldestServerMessage = getOldestServerMessage(messages);
          if (oldestServerMessage) {
            fetchMessages(channelId, oldestServerMessage.id);
          }
        }
      },
      {
        root: containerRef.current,
        rootMargin: "100px 0px 0px 0px",
        threshold: 0,
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [channelId, fetchMessages, hasMoreMessages, isLoading, messages]);

  return (
    <div
      ref={containerRef}
      className={styles.container}
      onScroll={handleScroll}
    >
      {/* Top sentinel for infinite scroll */}
      <div ref={topSentinelRef} className={styles.sentinel} />

      {/* Loading indicator */}
      {isLoading && hasMoreMessages && (
        <div className={styles.loadingMore}>
          <LoadingSpinner />
          <span>Loading older messages...</span>
        </div>
      )}

      {/* No more messages indicator */}
      {!hasMoreMessages && messages.length > 0 && (
        <div className={styles.noMore}>
          This is the beginning of the conversation
        </div>
      )}

      {/* Pinned Message Banner (F016) */}
      <PinnedMessageBanner channelId={channelId} />

      {/* Empty state */}
      {!isLoading && messages.length === 0 && (
        <div className={styles.empty}>
          <div className={styles.emptyIcon}>
            <MessageIcon />
          </div>
          <p className={styles.emptyText}>No messages yet</p>
          <p className={styles.emptyHint}>Be the first to send a message!</p>
        </div>
      )}

      {/* Messages with F035 Unread Separator */}
      {messages.map((message) => (
        <div key={message.id}>
          {/* F035: Show unread separator before the first unread message */}
          {firstUnreadId === message.id && (
            <UnreadSeparator separatorRef={unreadSeparatorRef} />
          )}
          <MessageItem
            message={message}
            isOwn={message.author.id === currentUserId}
            isEditing={editingMessageId === message.id}
            canManageMessages={canManageMessages}
          />
        </div>
      ))}

      {/* Bottom anchor for scrolling */}
      <div ref={bottomRef} className={styles.bottomAnchor} />
    </div>
  );
}

// Loading spinner component
function LoadingSpinner() {
  return (
    <svg
      className={styles.spinner}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="12" cy="12" r="10" opacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" />
    </svg>
  );
}

// Message icon for empty state
function MessageIcon() {
  return (
    <svg
      width="48"
      height="48"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}
