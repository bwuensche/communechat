// Pinned Messages Panel component (F016)

import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  usePinStore,
  type PinnedMessageWithAuthor,
} from "../../../stores/pins";
import { useMessagesStore } from "../../../stores/messages";
import { ChatMarkdown } from "../ChatMarkdown";
import styles from "./PinnedMessagesPanel.module.css";

interface PinnedMessagesPanelProps {
  channelId: string;
  canManageMessages: boolean;
  onClose: () => void;
}

export function PinnedMessagesPanel({
  channelId,
  canManageMessages,
  onClose,
}: PinnedMessagesPanelProps) {
  const { pinnedMessages, pinnedMessagesLoading, fetchPinnedMessages } =
    usePinStore(
      useShallow((s) => ({
        pinnedMessages: s.pinnedMessages,
        pinnedMessagesLoading: s.pinnedMessagesLoading,
        fetchPinnedMessages: s.fetchPinnedMessages,
      })),
    );
  const { unpinMessage, jumpToMessage } = useMessagesStore();

  const pins = pinnedMessages.get(channelId) || [];
  const loading = pinnedMessagesLoading.get(channelId) || false;

  useEffect(() => {
    fetchPinnedMessages(channelId);
  }, [channelId, fetchPinnedMessages]);

  return (
    <aside className={styles.panel}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <h2 className={styles.title}>Pinned Messages</h2>
          <span className={styles.count}>({pins.length}/50)</span>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close pinned messages"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      {/* Content */}
      <div className={styles.messagesContainer}>
        {loading ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
            <p>Loading pinned messages...</p>
          </div>
        ) : pins.length === 0 ? (
          <div className={styles.emptyState}>
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="currentColor"
              opacity="0.3"
            >
              <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
            </svg>
            <p className={styles.emptyText}>No pinned messages yet</p>
            <p className={styles.emptyHint}>
              Pin important messages to keep them easily accessible
            </p>
          </div>
        ) : (
          pins.map((message) => (
            <PinnedMessageItem
              key={message.id}
              message={message}
              canManageMessages={canManageMessages}
              onJump={() => {
                jumpToMessage(message.id, channelId);
                onClose();
              }}
              onUnpin={() => unpinMessage(message.id, channelId)}
            />
          ))
        )}
      </div>
    </aside>
  );
}

interface PinnedMessageItemProps {
  message: PinnedMessageWithAuthor;
  canManageMessages: boolean;
  onJump: () => void;
  onUnpin: () => void;
}

function PinnedMessageItem({
  message,
  canManageMessages,
  onJump,
  onUnpin,
}: PinnedMessageItemProps) {
  return (
    <div className={styles.messageItem}>
      {/* Avatar */}
      <img
        src={message.author.avatarUrl || "/default-avatar.png"}
        alt={message.author.displayName}
        className={styles.avatar}
      />

      {/* Content */}
      <div className={styles.messageContent}>
        {/* Header */}
        <div className={styles.messageHeader}>
          <span className={styles.username}>{message.author.displayName}</span>
          <span className={styles.timestamp}>
            {new Date(message.createdAt).toLocaleDateString()}
          </span>
        </div>

        {/* Message text */}
        <ChatMarkdown
          content={message.content}
          className={styles.messageText}
        />

        {/* Footer */}
        <div className={styles.messageFooter}>
          <span className={styles.pinnedBy}>
            Pinned by{" "}
            {message.pinnedBy.displayName || message.pinnedBy.username}
          </span>

          <div className={styles.actions}>
            <button
              className={styles.jumpButton}
              onClick={onJump}
              type="button"
            >
              Jump to message
            </button>

            {canManageMessages && (
              <button
                className={styles.unpinButton}
                onClick={onUnpin}
                title="Unpin message"
                type="button"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
