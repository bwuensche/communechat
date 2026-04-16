import { useEffect, useRef, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDMStore } from "../../../stores/dms";
import { DMMessageItem } from "../DMMessageItem";
import styles from "./DMMessageList.module.css";

interface DMMessageListProps {
  conversationId: string;
  currentUserId: string;
}

export function DMMessageList({
  conversationId,
  currentUserId,
}: DMMessageListProps) {
  const { messages, messagesLoading, messagesHasMore, fetchMessages } =
    useDMStore(
      useShallow((s) => ({
        messages: s.messages,
        messagesLoading: s.messagesLoading,
        messagesHasMore: s.messagesHasMore,
        fetchMessages: s.fetchMessages,
      })),
    );

  const scrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);

  const conversationMessages = messages.get(conversationId) || [];
  const isLoading = messagesLoading.get(conversationId) || false;
  const hasMore = messagesHasMore.get(conversationId) || false;

  // Initial fetch
  useEffect(() => {
    if (conversationId && !messages.has(conversationId)) {
      fetchMessages(conversationId);
    }
  }, [conversationId, messages, fetchMessages]);

  // Scroll to bottom on new messages if already at bottom
  useEffect(() => {
    if (isAtBottomRef.current && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [conversationMessages.length]);

  // Initial scroll to bottom
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView();
    }
  }, [conversationId]);

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;

    // Check if at bottom
    isAtBottomRef.current = scrollHeight - scrollTop - clientHeight < 100;

    // Load more when scrolled to top
    if (scrollTop < 100 && hasMore && !isLoading) {
      const oldestMessage = conversationMessages[0];
      if (oldestMessage) {
        fetchMessages(conversationId, oldestMessage.id);
      }
    }
  }, [conversationId, hasMore, isLoading, conversationMessages, fetchMessages]);

  const handleLoadMore = () => {
    if (hasMore && !isLoading) {
      const oldestMessage = conversationMessages[0];
      if (oldestMessage) {
        fetchMessages(conversationId, oldestMessage.id);
      }
    }
  };

  if (conversationMessages.length === 0 && isLoading) {
    return (
      <div className={styles.container}>
        <div className={styles.loadingState}>
          <div className={styles.spinner} />
          <span>Loading messages...</span>
        </div>
      </div>
    );
  }

  if (conversationMessages.length === 0) {
    return (
      <div className={styles.container}>
        <div className={styles.emptyState}>
          <div className={styles.emptyIcon}>
            <svg width="48" height="48" viewBox="0 0 48 48" fill="none">
              <path
                d="M8 14C8 11.7909 9.79086 10 12 10H36C38.2091 10 40 11.7909 40 14V30C40 32.2091 38.2091 34 36 34H26L18 42V34H12C9.79086 34 8 32.2091 8 30V14Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M16 19H32"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M16 25H26"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>
          <h3 className={styles.emptyTitle}>No messages yet</h3>
          <p className={styles.emptyDescription}>
            Start the conversation by sending a message below
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container} ref={scrollRef} onScroll={handleScroll}>
      {hasMore && (
        <div className={styles.loadMoreContainer}>
          <button
            className={styles.loadMoreButton}
            onClick={handleLoadMore}
            disabled={isLoading}
            type="button"
          >
            {isLoading ? (
              <>
                <div className={styles.smallSpinner} />
                Loading...
              </>
            ) : (
              "Load older messages"
            )}
          </button>
        </div>
      )}

      <div className={styles.messagesList}>
        {conversationMessages.map((message) => (
          <DMMessageItem
            key={message.id}
            message={message}
            isOwn={message.authorId === currentUserId}
            conversationId={conversationId}
          />
        ))}
      </div>

      <div ref={messagesEndRef} />
    </div>
  );
}
