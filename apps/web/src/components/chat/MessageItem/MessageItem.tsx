// Single message display component (F004c, F009, F011, F012, F015, F058)

import { useState, useRef, useCallback } from "react";
import type { Message } from "../../../stores/messages";
import { useMessagesStore } from "../../../stores/messages";
import { useThreadsStore } from "../../../stores/threads";
import { useToast } from "../../../hooks/useToast";
import { ChatMarkdown } from "../ChatMarkdown";
import { ComponentRenderer } from "../../ai";
import { StreamingComponentRenderer } from "../../ai/ComponentBlocks/StreamingComponentRenderer";
import { AttachmentPreview } from "../AttachmentPreview/AttachmentPreview";
import { ArtifactRefPreviewConnected } from "../ArtifactRefPreview";
import { LinkPreviews } from "../LinkPreviewCard";
import { sanitizePartialMarkdown } from "../../../utils/sanitize-partial-markdown";
import { ReactionBar } from "../ReactionBar/ReactionBar";
import { EmojiPicker } from "../EmojiPicker/EmojiPicker";
import { ThreadIndicator } from "../ThreadIndicator";
import { ConfirmationModal } from "../../ui";
import { ThreadStartModal } from "../ThreadStartModal";
import { SvgRecordingModal } from "../../ai/ComponentBlocks/SvgRecordingModal";
import styles from "./MessageItem.module.css";

interface MessageItemProps {
  message: Message;
  isOwn: boolean;
  isEditing: boolean;
  canManageMessages?: boolean; // F016: Permission to pin/unpin
}

export function MessageItem({
  message,
  isOwn,
  isEditing,
  canManageMessages,
}: MessageItemProps) {
  const {
    editMessage,
    deleteMessage,
    setEditingMessage,
    addReaction,
    removeReaction,
    pinMessage,
    unpinMessage,
  } = useMessagesStore();
  const { openThread, createThread, getThreadSummary } = useThreadsStore();
  const toast = useToast();
  const isDeleted = message.content === "[deleted]";
  const isStreaming = message.streaming === true;
  const threadSummary = getThreadSummary(message.id);

  const svgBlocks = !isDeleted
    ? message.components?.blocks?.filter((b) => b.type === "svg")
    : undefined;
  const hasSvgBlocks = svgBlocks && svgBlocks.length > 0;

  const [editContent, setEditContent] = useState(message.content);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showThreadModal, setShowThreadModal] = useState(false);
  const [threadModalError, setThreadModalError] = useState<
    string | undefined
  >();
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showRecordingModal, setShowRecordingModal] = useState(false);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);

  // Format timestamp
  const createdAt = new Date(message.createdAt);
  const today = new Date();
  const isToday = createdAt.toDateString() === today.toDateString();

  const formattedTime = isToday
    ? createdAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : createdAt.toLocaleDateString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });

  const handleStartEdit = () => {
    setEditContent(message.content);
    setEditingMessage(message.id);
  };

  const handleCancelEdit = () => {
    setEditingMessage(null);
    setEditContent(message.content);
  };

  const handleSaveEdit = () => {
    if (editContent.trim() && editContent !== message.content) {
      editMessage(message.id, editContent.trim());
    } else {
      handleCancelEdit();
    }
  };

  const handleDelete = () => {
    setShowDeleteModal(true);
  };

  const handleConfirmDelete = () => {
    deleteMessage(message.id);
    setShowDeleteModal(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === "Escape") {
      handleCancelEdit();
    }
  };

  // Thread handlers (F011)
  const handleStartThread = () => {
    setThreadModalError(undefined);
    setShowThreadModal(true);
  };

  const handleConfirmStartThread = (content: string): boolean => {
    const success = createThread(message.id, message.channelId, content);
    if (success) {
      setShowThreadModal(false);
      setThreadModalError(undefined);
    } else {
      setThreadModalError(
        "Unable to start thread. Please check your connection and try again.",
      );
      toast.error(
        "Connection Error",
        "Unable to start thread. Please check your connection.",
      );
    }
    return success;
  };

  const handleOpenThread = () => {
    if (threadSummary) {
      openThread(threadSummary.id);
    }
  };

  // Emoji picker handlers
  const handleToggleEmojiPicker = useCallback(() => {
    setShowEmojiPicker((prev) => !prev);
  }, []);

  const handleEmojiSelect = useCallback(
    (emoji: string) => {
      addReaction(message.id, message.channelId, emoji);
      setShowEmojiPicker(false);
    },
    [message.id, message.channelId, addReaction],
  );

  const handleCloseEmojiPicker = useCallback(() => {
    setShowEmojiPicker(false);
  }, []);

  return (
    <div
      className={`${styles.message} ${message.pending ? styles.pending : ""} ${
        isEditing ? styles.editing : ""
      }`}
      data-message-id={message.id}
    >
      {/* Avatar */}
      <div className={styles.avatar}>
        {message.author.avatarUrl ? (
          <img
            src={message.author.avatarUrl}
            alt={message.author.displayName}
            className={styles.avatarImage}
          />
        ) : (
          <div className={styles.avatarPlaceholder}>
            {message.author.username[0]?.toUpperCase() || "?"}
          </div>
        )}
      </div>

      {/* Message body */}
      <div className={styles.body}>
        {/* Header */}
        <div className={styles.header}>
          <span className={styles.username}>{message.author.displayName}</span>
          {isStreaming ? (
            <span className={styles.streamingBadge}>
              <span className={styles.streamingDot} />
              Streaming...
            </span>
          ) : (
            <span className={styles.timestamp}>{formattedTime}</span>
          )}
          {message.editedAt && !isDeleted && !isStreaming && (
            <span className={styles.edited}>(edited)</span>
          )}
          {message.pending && (
            <span className={styles.sending}>sending...</span>
          )}
          {/* Pin Badge (F016) */}
          {message.isPinned && message.pinnedBy && (
            <span
              className={styles.pinBadge}
              title={`Pinned by ${message.pinnedBy.displayName || message.pinnedBy.username}`}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
              </svg>
              Pinned
            </span>
          )}
        </div>

        {/* Content */}
        {isEditing ? (
          <div className={styles.editContainer}>
            <textarea
              className={styles.editInput}
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
              maxLength={2000}
            />
            <div className={styles.editHint}>
              Press Enter to save, Escape to cancel
            </div>
          </div>
        ) : isDeleted ? (
          <div className={styles.deletedContent}>[deleted]</div>
        ) : isStreaming ? (
          <div className={styles.streamingContent}>
            <ChatMarkdown
              content={sanitizePartialMarkdown(message.content)}
              className={styles.content}
            />
            <span className={styles.streamingCursor} />
          </div>
        ) : (
          <ChatMarkdown content={message.content} className={styles.content} />
        )}

        {/* GenUI Component Blocks — streaming or static */}
        {!isDeleted && message.streamingComponents && (
          <StreamingComponentRenderer
            streaming={message.streamingComponents}
            messageId={message.id}
            channelId={message.channelId}
          />
        )}
        {!isDeleted && !message.streamingComponents && message.components && (
          <ComponentRenderer
            components={message.components}
            messageId={message.id}
            channelId={message.channelId}
          />
        )}

        {/* Link Previews (F015) */}
        {!isDeleted &&
          message.linkPreviews &&
          message.linkPreviews.length > 0 && (
            <LinkPreviews previews={message.linkPreviews} />
          )}

        {/* Attachments (F009) */}
        {!isDeleted &&
          message.attachments &&
          message.attachments.length > 0 && (
            <AttachmentPreview attachments={message.attachments} />
          )}

        {/* Artifact References (F058) */}
        {!isDeleted &&
          message.artifactRefs &&
          message.artifactRefs.length > 0 && (
            <ArtifactRefPreviewConnected artifactRefs={message.artifactRefs} />
          )}

        {/* Reactions (F012) */}
        {!isDeleted && !message.pending && !isStreaming && (
          <ReactionBar
            messageId={message.id}
            channelId={message.channelId}
            reactions={message.reactions || []}
            onAddReaction={addReaction}
            onRemoveReaction={removeReaction}
          />
        )}

        {/* Thread Indicator (F011) */}
        {threadSummary && (
          <ThreadIndicator
            threadId={threadSummary.id}
            replyCount={threadSummary.replyCount}
            lastReplyAt={threadSummary.lastReplyAt}
            lastReplyAuthor={threadSummary.lastReplyAuthor}
            onClick={handleOpenThread}
          />
        )}
      </div>

      {/* Actions with Quick React Bar (F012 Enhancement) */}
      {!isDeleted && !isEditing && !message.pending && !isStreaming && (
        <div className={styles.actions}>
          {/* Quick React Bar */}
          <div className={styles.quickReactBar}>
            {["👍", "❤️", "😂", "😮"].map((emoji) => (
              <button
                key={emoji}
                type="button"
                className={styles.quickReactButton}
                onClick={(e) => {
                  addReaction(message.id, message.channelId, emoji);
                  e.currentTarget.blur();
                }}
                title={`React with ${emoji}`}
              >
                {emoji}
              </button>
            ))}
            {/* Add reaction button with full emoji picker */}
            <div className={styles.emojiPickerContainer}>
              <button
                ref={emojiButtonRef}
                type="button"
                className={styles.quickReactButton}
                onClick={(e) => {
                  handleToggleEmojiPicker();
                  e.currentTarget.blur();
                }}
                title="Add reaction"
              >
                +
              </button>
              {showEmojiPicker && (
                <div className={styles.emojiPickerPopover}>
                  <EmojiPicker
                    onSelect={handleEmojiSelect}
                    onClose={handleCloseEmojiPicker}
                  />
                </div>
              )}
            </div>
          </div>

          <div className={styles.actionButtons}>
            {/* Record SVG Animation */}
            {hasSvgBlocks && (
              <button
                className={styles.actionButton}
                onClick={() => setShowRecordingModal(true)}
                title="Record animation"
                type="button"
                aria-label="Record animation as video"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="8" />
                </svg>
              </button>
            )}
            {/* Start Thread (F011) - only show if no thread exists */}
            {!threadSummary && (
              <button
                className={styles.actionButton}
                onClick={handleStartThread}
                title="Start thread"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M4 4h16v12H5.17L4 17.17V4m0-2c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2H4z" />
                </svg>
              </button>
            )}
            {/* Pin/Unpin (F016) - only for users with MANAGE_MESSAGES permission */}
            {canManageMessages && (
              <button
                className={`${styles.actionButton} ${message.isPinned ? styles.pinned : ""}`}
                onClick={() => {
                  if (message.isPinned) {
                    unpinMessage(message.id, message.channelId);
                  } else {
                    pinMessage(message.id, message.channelId);
                  }
                }}
                title={message.isPinned ? "Unpin message" : "Pin message"}
                type="button"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill={
                    message.isPinned
                      ? "var(--color-primary-500)"
                      : "currentColor"
                  }
                >
                  <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
                </svg>
              </button>
            )}
            {/* Edit - only for own messages */}
            {isOwn && (
              <button
                className={styles.actionButton}
                onClick={handleStartEdit}
                title="Edit message"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
                </svg>
              </button>
            )}
            {/* Delete - only for own messages */}
            {isOwn && (
              <button
                className={styles.actionButton}
                onClick={handleDelete}
                title="Delete message"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
                </svg>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmationModal
        isOpen={showDeleteModal}
        title="Delete Message"
        message="Are you sure you want to delete this message? This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setShowDeleteModal(false)}
      />

      {/* Thread Start Modal */}
      <ThreadStartModal
        isOpen={showThreadModal}
        onStart={handleConfirmStartThread}
        onCancel={() => {
          setShowThreadModal(false);
          setThreadModalError(undefined);
        }}
        error={threadModalError}
      />

      {/* SVG Recording Modal */}
      {hasSvgBlocks && showRecordingModal && (
        <SvgRecordingModal
          isOpen={showRecordingModal}
          svgContent={
            (svgBlocks[0] as { type: string; content: string }).content
          }
          onClose={() => setShowRecordingModal(false)}
        />
      )}
    </div>
  );
}
