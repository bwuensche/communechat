import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDMStore } from "../../../stores/dms";
import { DMConversationItem } from "../DMConversationItem";
import styles from "./DMSidebar.module.css";

interface DMSidebarProps {
  currentUserId: string;
  onClose: () => void;
}

export function DMSidebar({ currentUserId, onClose }: DMSidebarProps) {
  const {
    conversations,
    conversationsLoading,
    currentConversationId,
    fetchConversations,
    openConversation,
    openCreateModal,
  } = useDMStore(
    useShallow((s) => ({
      conversations: s.conversations,
      conversationsLoading: s.conversationsLoading,
      currentConversationId: s.currentConversationId,
      fetchConversations: s.fetchConversations,
      openConversation: s.openConversation,
      openCreateModal: s.openCreateModal,
    })),
  );

  const [filterQuery, setFilterQuery] = useState("");

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  const filteredConversations = filterQuery
    ? conversations.filter((c) => {
        const searchLower = filterQuery.toLowerCase();
        if (c.name?.toLowerCase().includes(searchLower)) return true;
        return c.participants.some(
          (p) =>
            p.username.toLowerCase().includes(searchLower) ||
            p.displayName?.toLowerCase().includes(searchLower),
        );
      })
    : conversations;

  const handleConversationClick = (conversationId: string) => {
    openConversation(conversationId);
  };

  return (
    <aside className={styles.sidebar}>
      <header className={styles.header}>
        <h2 className={styles.title}>Messages</h2>
        <div className={styles.headerActions}>
          <button
            className={styles.iconButton}
            onClick={openCreateModal}
            title="New message"
            type="button"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path
                d="M10 4V16M4 10H16"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
          <button
            className={styles.iconButton}
            onClick={onClose}
            title="Close"
            type="button"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path
                d="M5 5L15 15M15 5L5 15"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      <div className={styles.searchContainer}>
        <div className={styles.searchInputWrapper}>
          <svg
            className={styles.searchIcon}
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
          >
            <path
              d="M7 12C9.76142 12 12 9.76142 12 7C12 4.23858 9.76142 2 7 2C4.23858 2 2 4.23858 2 7C2 9.76142 4.23858 12 7 12Z"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M10.5 10.5L14 14"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Find a conversation"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
          />
        </div>
      </div>

      <div className={styles.conversationsList}>
        {conversationsLoading && conversations.length === 0 ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
            <span>Loading conversations...</span>
          </div>
        ) : filteredConversations.length === 0 ? (
          <div className={styles.emptyState}>
            {filterQuery ? (
              <>
                <span className={styles.emptyIcon}>
                  <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                    <path
                      d="M14 24C19.5228 24 24 19.5228 24 14C24 8.47715 19.5228 4 14 4C8.47715 4 4 8.47715 4 14C4 19.5228 8.47715 24 14 24Z"
                      stroke="currentColor"
                      strokeWidth="2"
                    />
                    <path
                      d="M21 21L28 28"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
                <p>No conversations found</p>
              </>
            ) : (
              <>
                <span className={styles.emptyIcon}>
                  <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
                    <path
                      d="M28 20V24C28 25.1046 27.1046 26 26 26H6C4.89543 26 4 25.1046 4 24V8C4 6.89543 4.89543 6 6 6H26C27.1046 6 28 6.89543 28 8V12"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                    <path
                      d="M4 10L16 17L28 10"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <p>No messages yet</p>
                <button
                  className={styles.startButton}
                  onClick={openCreateModal}
                  type="button"
                >
                  Start a conversation
                </button>
              </>
            )}
          </div>
        ) : (
          filteredConversations.map((conversation) => (
            <DMConversationItem
              key={conversation.id}
              conversation={conversation}
              isActive={conversation.id === currentConversationId}
              currentUserId={currentUserId}
              onClick={() => handleConversationClick(conversation.id)}
            />
          ))
        )}
      </div>
    </aside>
  );
}
