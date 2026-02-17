import { useMemo } from "react";
import type { DMConversationPreview } from "@commune/types";
import { PresenceIndicator } from "../../profile";
import styles from "./DMConversationItem.module.css";

interface DMConversationItemProps {
  conversation: DMConversationPreview;
  isActive: boolean;
  currentUserId: string;
  onClick: () => void;
}

export function DMConversationItem({
  conversation,
  isActive,
  currentUserId,
  onClick,
}: DMConversationItemProps) {
  // Get the "other" user for 1:1 DMs, or participants for group
  const otherParticipants = useMemo(() => {
    return conversation.participants.filter((p) => p.id !== currentUserId);
  }, [conversation.participants, currentUserId]);

  const displayName = useMemo(() => {
    if (conversation.isGroup && conversation.name) {
      return conversation.name;
    }
    if (conversation.isGroup) {
      // Show first 3 names, then +N
      const names = otherParticipants
        .slice(0, 3)
        .map((p) => p.displayName || p.username);
      if (otherParticipants.length > 3) {
        return `${names.join(", ")} +${otherParticipants.length - 3}`;
      }
      return names.join(", ");
    }
    // 1:1 DM
    const other = otherParticipants[0];
    return other?.displayName || other?.username || "Unknown";
  }, [conversation, otherParticipants]);

  const avatarUser = otherParticipants[0];
  const timeAgo = useMemo(() => {
    if (!conversation.lastMessageAt) return "";
    const date = new Date(conversation.lastMessageAt);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1) return "now";
    if (diffMins < 60) return `${diffMins}m`;
    if (diffHours < 24) return `${diffHours}h`;
    if (diffDays < 7) return `${diffDays}d`;
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  }, [conversation.lastMessageAt]);

  return (
    <button
      className={`${styles.item} ${isActive ? styles.active : ""}`}
      onClick={onClick}
      type="button"
    >
      <div className={styles.avatarContainer}>
        {conversation.isGroup ? (
          <div className={styles.groupAvatar}>
            {otherParticipants.slice(0, 2).map((p, i) => (
              <div
                key={p.id}
                className={`${styles.groupAvatarPart} ${i === 1 ? styles.groupAvatarSecond : ""}`}
              >
                {p.avatarUrl ? (
                  <img
                    src={p.avatarUrl}
                    alt=""
                    className={styles.avatarImage}
                  />
                ) : (
                  <span className={styles.avatarInitial}>
                    {(p.displayName || p.username).charAt(0).toUpperCase()}
                  </span>
                )}
              </div>
            ))}
          </div>
        ) : avatarUser ? (
          <div className={styles.avatar}>
            {avatarUser.avatarUrl ? (
              <img
                src={avatarUser.avatarUrl}
                alt=""
                className={styles.avatarImage}
              />
            ) : (
              <span className={styles.avatarInitial}>
                {(avatarUser.displayName || avatarUser.username)
                  .charAt(0)
                  .toUpperCase()}
              </span>
            )}
            <div className={styles.presenceWrapper}>
              <PresenceIndicator status={avatarUser.status} size="sm" />
            </div>
          </div>
        ) : (
          <div className={styles.avatar}>
            <span className={styles.avatarInitial}>?</span>
          </div>
        )}
      </div>

      <div className={styles.content}>
        <div className={styles.header}>
          <span className={styles.name}>{displayName}</span>
          {timeAgo && <span className={styles.time}>{timeAgo}</span>}
        </div>
        {conversation.lastMessagePreview && (
          <p className={styles.preview}>{conversation.lastMessagePreview}</p>
        )}
      </div>

      {conversation.unreadCount > 0 && (
        <span className={styles.unreadBadge}>
          {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
        </span>
      )}
    </button>
  );
}
