// Thread panel component (F011)
// Slide-out panel showing thread conversation

import { useRef, useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useThreadsStore, type ThreadMessage } from "../../../stores/threads";
import { ChatMarkdown } from "../ChatMarkdown";
import styles from "./ThreadPanel.module.css";

interface ThreadPanelProps {
  onClose: () => void;
}

export function ThreadPanel({ onClose }: ThreadPanelProps) {
  const {
    activeThreadId,
    activeThread,
    threadMessages,
    threadLoading,
    threadHasMore,
    replyToThread,
    fetchThreadMessages,
  } = useThreadsStore(
    useShallow((s) => ({
      activeThreadId: s.activeThreadId,
      activeThread: s.activeThread,
      threadMessages: s.threadMessages,
      threadLoading: s.threadLoading,
      threadHasMore: s.threadHasMore,
      replyToThread: s.replyToThread,
      fetchThreadMessages: s.fetchThreadMessages,
    })),
  );
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const parentContentRef = useRef<HTMLDivElement>(null);

  const [isParentCollapsed, setIsParentCollapsed] = useState(true);
  const [needsCollapse, setNeedsCollapse] = useState(false);

  const COLLAPSE_THRESHOLD = 100;

  // Measure content height to determine if collapse UI is needed
  useEffect(() => {
    const el = parentContentRef.current;
    if (!el) return;

    const check = () => setNeedsCollapse(el.scrollHeight > COLLAPSE_THRESHOLD);
    check();

    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeThread?.parentMessage.content]);

  // Reset collapse state when switching threads
  useEffect(() => {
    setIsParentCollapsed(true);
  }, [activeThreadId]);

  // Get messages for active thread
  const messages = activeThreadId
    ? threadMessages.get(activeThreadId) || []
    : [];
  const isLoading = activeThreadId
    ? threadLoading.get(activeThreadId) || false
    : false;
  const hasMore = activeThreadId
    ? threadHasMore.get(activeThreadId) || false
    : false;

  // Auto-scroll to bottom when new messages arrive
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  // Focus input when thread opens
  useEffect(() => {
    if (activeThread) {
      inputRef.current?.focus();
    }
  }, [activeThread]);

  const handleLoadMore = () => {
    if (!activeThreadId || isLoading || !hasMore) return;
    const oldestMessage = messages[0];
    if (oldestMessage) {
      fetchThreadMessages(activeThreadId, oldestMessage.id);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const content = inputRef.current?.value.trim();
    if (!content || !activeThreadId) return;

    replyToThread(activeThreadId, content);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  // Format timestamp
  const formatTime = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  // Format full date
  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return "Today";
    }
    if (date.toDateString() === yesterday.toDateString()) {
      return "Yesterday";
    }
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  if (!activeThread) {
    return null;
  }

  const isArchived = !!activeThread.archivedAt;

  return (
    <aside className={styles.panel}>
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <h3 className={styles.title}>Thread</h3>
          {activeThread.name && (
            <span className={styles.threadName}>{activeThread.name}</span>
          )}
          <span className={styles.replyCount}>
            {activeThread.replyCount}{" "}
            {activeThread.replyCount === 1 ? "reply" : "replies"}
          </span>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close thread"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      {/* Parent message */}
      <div className={styles.parentMessage}>
        <div className={styles.avatar}>
          {activeThread.parentMessage.author.avatarUrl ? (
            <img
              src={activeThread.parentMessage.author.avatarUrl}
              alt={activeThread.parentMessage.author.username}
              className={styles.avatarImage}
            />
          ) : (
            <span className={styles.avatarPlaceholder}>
              {activeThread.parentMessage.author.username[0]?.toUpperCase() ||
                "?"}
            </span>
          )}
        </div>
        <div className={styles.parentContent}>
          <div className={styles.parentHeader}>
            <span className={styles.username}>
              {activeThread.parentMessage.author.displayName ||
                activeThread.parentMessage.author.username}
            </span>
            <span className={styles.timestamp}>
              {formatDate(activeThread.createdAt)} at{" "}
              {formatTime(activeThread.createdAt)}
            </span>
          </div>

          <div
            className={`${styles.contentWrapper} ${needsCollapse && isParentCollapsed ? styles.collapsed : ""}`}
          >
            <div ref={parentContentRef}>
              <ChatMarkdown
                content={activeThread.parentMessage.content}
                className={styles.messageContent}
              />
            </div>
            {needsCollapse && isParentCollapsed && (
              <div className={styles.fadeOverlay} aria-hidden="true" />
            )}
          </div>

          {needsCollapse && (
            <button
              className={styles.toggleButton}
              onClick={() => setIsParentCollapsed((prev) => !prev)}
              type="button"
            >
              {isParentCollapsed ? "Show more" : "Show less"}
            </button>
          )}
        </div>
      </div>

      <div className={styles.divider}>
        <span className={styles.dividerText}>
          {activeThread.replyCount}{" "}
          {activeThread.replyCount === 1 ? "reply" : "replies"}
        </span>
      </div>

      {/* Thread messages */}
      <div className={styles.messagesContainer}>
        {hasMore && (
          <button
            className={styles.loadMoreButton}
            onClick={handleLoadMore}
            disabled={isLoading}
          >
            {isLoading ? "Loading..." : "Load older replies"}
          </button>
        )}

        {messages.map((message) => (
          <ThreadMessageItem
            key={message.id}
            message={message}
            formatTime={formatTime}
          />
        ))}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      {isArchived ? (
        <div className={styles.archivedNotice}>
          This thread has been archived. You cannot reply.
        </div>
      ) : (
        <form className={styles.composer} onSubmit={handleSubmit}>
          <textarea
            ref={inputRef}
            className={styles.input}
            placeholder="Reply to thread..."
            onKeyDown={handleKeyDown}
            rows={1}
          />
          <button
            type="submit"
            className={styles.sendButton}
            aria-label="Send reply"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
            </svg>
          </button>
        </form>
      )}
    </aside>
  );
}

// Thread message item component
function ThreadMessageItem({
  message,
  formatTime,
}: {
  message: ThreadMessage;
  formatTime: (dateStr: string) => string;
}) {
  return (
    <div
      className={`${styles.message} ${message.pending ? styles.pending : ""}`}
    >
      <div className={styles.avatar}>
        {message.author.avatarUrl ? (
          <img
            src={message.author.avatarUrl}
            alt={message.author.username}
            className={styles.avatarImage}
          />
        ) : (
          <span className={styles.avatarPlaceholder}>
            {message.author.username[0]?.toUpperCase() || "?"}
          </span>
        )}
      </div>
      <div className={styles.messageBody}>
        <div className={styles.messageHeader}>
          <span className={styles.username}>
            {message.author.displayName || message.author.username}
          </span>
          <span className={styles.timestamp}>
            {formatTime(message.createdAt)}
          </span>
          {message.pending && (
            <span className={styles.sending}>Sending...</span>
          )}
        </div>
        <ChatMarkdown
          content={message.content}
          className={styles.messageContent}
        />
        {message.error && <span className={styles.error}>{message.error}</span>}
      </div>
    </div>
  );
}
