// Pinned Message Banner component (F016)
// Shows the most recently pinned message at the top of the chat area

import { useShallow } from "zustand/react/shallow";
import { usePinStore } from "../../../stores/pins";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./PinnedMessageBanner.module.css";

interface PinnedMessageBannerProps {
  channelId: string;
}

export function PinnedMessageBanner({ channelId }: PinnedMessageBannerProps) {
  const { pinnedMessages } = usePinStore(
    useShallow((s) => ({ pinnedMessages: s.pinnedMessages })),
  );
  const { jumpToMessage, togglePinnedPanel } = useMessagesStore();

  const pins = pinnedMessages.get(channelId) || [];

  // Don't render if no pinned messages
  if (pins.length === 0) return null;

  // Get the most recently pinned message (pins are ordered by pinnedAt DESC)
  const latestPin = pins[0];

  // Type guard - should never happen after length check, but TypeScript needs it
  if (!latestPin) return null;

  const additionalCount = pins.length - 1;

  const handleClick = () => {
    jumpToMessage(latestPin.id, channelId);
  };

  const handleMoreClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    togglePinnedPanel(channelId);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleClick();
    }
  };

  // Format timestamp
  const formatTime = (date: string | Date) => {
    const d = new Date(date);
    return d.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  };

  return (
    <div
      className={styles.banner}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      role="button"
      tabIndex={0}
      aria-label={`Pinned message by ${latestPin.author.displayName}: ${latestPin.content}. Click to jump to message.`}
    >
      {/* Pin icon */}
      <div className={styles.pinIcon}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
        </svg>
      </div>

      {/* Author avatar */}
      <img
        src={latestPin.author.avatarUrl || "/default-avatar.png"}
        alt=""
        className={styles.avatar}
      />

      {/* Content */}
      <div className={styles.content}>
        <span className={styles.author}>{latestPin.author.displayName}</span>
        <span className={styles.separator}>:</span>
        <span className={styles.text}>{latestPin.content}</span>
      </div>

      {/* Timestamp */}
      <span className={styles.time}>{formatTime(latestPin.pinnedAt)}</span>

      {/* More badge */}
      {additionalCount > 0 && (
        <button
          className={styles.moreBadge}
          onClick={handleMoreClick}
          type="button"
          aria-label={`View ${additionalCount} more pinned messages`}
        >
          +{additionalCount} more
        </button>
      )}

      {/* Jump hint */}
      <span className={styles.jumpHint}>Click to jump</span>
    </div>
  );
}
