// DM message display component (F013, F015)

import { useState, useMemo } from "react";
import type { DMMessageWithAuthor } from "@commune/types";
import { useShallow } from "zustand/react/shallow";
import { useDMStore } from "../../../stores/dms";
import { ChatMarkdown } from "../../chat/ChatMarkdown";
import { ReactionBar } from "../../chat/ReactionBar";
import { LinkPreviews } from "../../chat/LinkPreviewCard";
import styles from "./DMMessageItem.module.css";

interface DMMessageItemProps {
  message: DMMessageWithAuthor & {
    nonce?: string;
    pending?: boolean;
    error?: string;
  };
  isOwn: boolean;
  conversationId: string;
}

export function DMMessageItem({
  message,
  isOwn,
  conversationId,
}: DMMessageItemProps) {
  const {
    editMessage,
    deleteMessage,
    setEditingMessage,
    editingMessageId,
    addReaction,
    removeReaction,
  } = useDMStore(
    useShallow((s) => ({
      editMessage: s.editMessage,
      deleteMessage: s.deleteMessage,
      setEditingMessage: s.setEditingMessage,
      editingMessageId: s.editingMessageId,
      addReaction: s.addReaction,
      removeReaction: s.removeReaction,
    })),
  );
  const [editContent, setEditContent] = useState(message.content);
  const isEditing = editingMessageId === message.id;
  const isDeleted =
    message.deletedAt !== null || message.content === "[deleted]";

  const formattedTime = useMemo(() => {
    const date = new Date(message.createdAt);
    const today = new Date();
    const isToday = date.toDateString() === today.toDateString();

    if (isToday) {
      return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    }
    return date.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }, [message.createdAt]);

  const handleEdit = () => {
    if (editContent.trim() && editContent !== message.content) {
      editMessage(message.id, editContent.trim());
    } else {
      setEditingMessage(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleEdit();
    }
    if (e.key === "Escape") {
      setEditingMessage(null);
      setEditContent(message.content);
    }
  };

  const handleAddReaction = (emoji: string) => {
    addReaction(message.id, conversationId, emoji);
  };

  const handleRemoveReaction = (emoji: string) => {
    removeReaction(message.id, conversationId, emoji);
  };

  return (
    <div
      className={`${styles.message} ${message.pending ? styles.pending : ""}`}
    >
      <div className={styles.avatar}>
        {message.author.avatarUrl ? (
          <img
            src={message.author.avatarUrl}
            alt=""
            className={styles.avatarImage}
          />
        ) : (
          <span className={styles.avatarInitial}>
            {(message.author.displayName || message.author.username)
              .charAt(0)
              .toUpperCase()}
          </span>
        )}
      </div>

      <div className={styles.content}>
        <div className={styles.header}>
          <span className={styles.author}>
            {message.author.displayName || message.author.username}
          </span>
          <span className={styles.timestamp}>{formattedTime}</span>
          {message.editedAt && <span className={styles.edited}>(edited)</span>}
          {message.pending && (
            <span className={styles.pendingBadge}>Sending...</span>
          )}
          {message.error && (
            <span className={styles.errorBadge}>{message.error}</span>
          )}
        </div>

        {isEditing ? (
          <div className={styles.editContainer}>
            <textarea
              className={styles.editInput}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
            />
            <div className={styles.editActions}>
              <button
                className={styles.editCancel}
                onClick={() => {
                  setEditingMessage(null);
                  setEditContent(message.content);
                }}
                type="button"
              >
                Cancel
              </button>
              <button
                className={styles.editSave}
                onClick={handleEdit}
                type="button"
              >
                Save
              </button>
            </div>
          </div>
        ) : (
          <ChatMarkdown
            content={message.content}
            className={`${styles.body} ${isDeleted ? styles.deleted : ""}`}
          />
        )}

        {/* Link Previews (F015) */}
        {!isDeleted &&
          message.linkPreviews &&
          message.linkPreviews.length > 0 && (
            <LinkPreviews previews={message.linkPreviews} />
          )}

        {!isDeleted && message.reactions && message.reactions.length > 0 && (
          <ReactionBar
            messageId={message.id}
            channelId={conversationId}
            reactions={message.reactions}
            onAddReaction={handleAddReaction}
            onRemoveReaction={handleRemoveReaction}
          />
        )}
      </div>

      {!isEditing && !isDeleted && isOwn && (
        <div className={styles.actions}>
          <button
            className={styles.actionButton}
            onClick={() => setEditingMessage(message.id)}
            title="Edit"
            type="button"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M11.5 2.5L13.5 4.5M10 4L3 11V13H5L12 6L10 4Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button
            className={styles.actionButton}
            onClick={() => deleteMessage(message.id)}
            title="Delete"
            type="button"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path
                d="M3 4H13M6 4V3C6 2.44772 6.44772 2 7 2H9C9.55228 2 10 2.44772 10 3V4M12 4V13C12 13.5523 11.5523 14 11 14H5C4.44772 14 4 13.5523 4 13V4H12Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
