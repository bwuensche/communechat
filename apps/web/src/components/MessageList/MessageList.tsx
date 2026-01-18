// MessageList component with infinite scroll (F004c)

import { useEffect, useRef, useCallback } from "react";
import { useMessagesStore } from "../../stores/messages";
import { useThreadsStore } from "../../stores/threads";
import { MessageItem } from "../MessageItem/MessageItem";
import { PinnedMessageBanner } from "../PinnedMessageBanner/PinnedMessageBanner";
import styles from "./MessageList.module.css";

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
  const isAtBottomRef = useRef(true);
  const prevMessagesLengthRef = useRef(0);

  const {
    getChannelMessages,
    fetchMessages,
    fetchPinnedMessages,
    hasMore,
    loading,
    editingMessageId,
  } = useMessagesStore();

  const messages = getChannelMessages(channelId);
  const isLoading = loading.get(channelId) || false;
  const hasMoreMessages = hasMore.get(channelId) ?? true;

  // Fetch initial messages
  useEffect(() => {
    fetchMessages(channelId);
  }, [channelId, fetchMessages]);

  // Fetch pinned messages for banner (F016)
  useEffect(() => {
    fetchPinnedMessages(channelId);
  }, [channelId, fetchPinnedMessages]);

  // Fetch thread summaries for loaded messages (F011)
  const { fetchThreadSummaries } = useThreadsStore();
  useEffect(() => {
    if (messages.length > 0) {
      const messageIds = messages.map((m) => m.id);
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
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
    prevMessagesLengthRef.current = messages.length;
  }, [messages.length]);

  // Initial scroll to bottom
  useEffect(() => {
    if (messages.length > 0 && prevMessagesLengthRef.current === 0) {
      bottomRef.current?.scrollIntoView();
    }
  }, [messages.length]);

  // Infinite scroll - load more when scrolling to top
  useEffect(() => {
    const sentinel = topSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && hasMoreMessages && !isLoading) {
          const oldestMessage = messages[0];
          if (oldestMessage) {
            fetchMessages(channelId, oldestMessage.id);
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

      {/* Messages */}
      {messages.map((message) => (
        <MessageItem
          key={message.id}
          message={message}
          isOwn={message.author.id === currentUserId}
          isEditing={editingMessageId === message.id}
          canManageMessages={canManageMessages}
        />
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
