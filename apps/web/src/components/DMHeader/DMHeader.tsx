import { useMemo } from "react";
import type { DMConversationWithParticipants } from "@commune/types";
import { PresenceIndicator } from "../PresenceIndicator";
import { usePresenceStore, formatLastSeen } from "../../stores/presence";
import styles from "./DMHeader.module.css";

interface DMHeaderProps {
  conversation: DMConversationWithParticipants;
  currentUserId: string;
  onClose: () => void;
}

export function DMHeader({
  conversation,
  currentUserId,
  onClose,
}: DMHeaderProps) {
  const otherParticipants = useMemo(() => {
    return conversation.participants.filter((p) => p.userId !== currentUserId);
  }, [conversation.participants, currentUserId]);

  const displayName = useMemo(() => {
    if (conversation.isGroup && conversation.name) {
      return conversation.name;
    }
    if (conversation.isGroup) {
      const names = otherParticipants
        .slice(0, 3)
        .map((p) => p.user.displayName || p.user.username);
      if (otherParticipants.length > 3) {
        return `${names.join(", ")} +${otherParticipants.length - 3}`;
      }
      return names.join(", ");
    }
    const other = otherParticipants[0];
    return other?.user.displayName || other?.user.username || "Unknown";
  }, [conversation, otherParticipants]);

  // Get presence data from store for real-time updates
  const getUserPresence = usePresenceStore((state) => state.getUserPresence);

  const { statusText, activityText, customStatus, activity } = useMemo(() => {
    if (conversation.isGroup) {
      return {
        statusText: `${conversation.participants.length} members`,
        activityText: null,
        customStatus: null,
        activity: null,
      };
    }
    const other = otherParticipants[0];
    if (!other)
      return {
        statusText: "",
        activityText: null,
        customStatus: null,
        activity: null,
      };

    // Get real-time presence from store
    const presence = getUserPresence(other.userId);
    const status = presence?.status || other.user.status || "offline";

    const statusMap: Record<string, string> = {
      online: "Online",
      idle: "Idle",
      dnd: "Do not disturb",
      offline: "Offline",
    };

    let activityStr: string | null = null;

    // Add activity info
    if (presence?.activity?.details) {
      activityStr = presence.activity.details;
    }

    // Add "Last seen" for offline users
    if (status === "offline" && presence?.lastSeen) {
      activityStr = `Last seen ${formatLastSeen(presence.lastSeen)}`;
    }

    return {
      statusText: statusMap[status] || "Offline",
      activityText: activityStr,
      customStatus: presence?.customStatus || null,
      activity: presence?.activity || null,
    };
  }, [conversation, otherParticipants, getUserPresence]);

  const avatarUser = otherParticipants[0]?.user;

  return (
    <header className={styles.header}>
      <div className={styles.info}>
        {conversation.isGroup ? (
          <div className={styles.groupAvatar}>
            {otherParticipants.slice(0, 2).map((p, i) => (
              <div
                key={p.userId}
                className={`${styles.groupAvatarPart} ${i === 1 ? styles.groupAvatarSecond : ""}`}
              >
                {p.user.avatarUrl ? (
                  <img src={p.user.avatarUrl} alt="" />
                ) : (
                  <span>
                    {(p.user.displayName || p.user.username)
                      .charAt(0)
                      .toUpperCase()}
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
          </div>
        ) : (
          <div className={styles.avatar}>
            <span className={styles.avatarInitial}>?</span>
          </div>
        )}

        <div className={styles.details}>
          <h2 className={styles.name}>{displayName}</h2>
          <div className={styles.status}>
            {!conversation.isGroup && avatarUser && (
              <PresenceIndicator
                status={avatarUser.status}
                size="sm"
                customStatus={customStatus}
                activity={activity}
              />
            )}
            <span className={styles.statusText}>
              {statusText}
              {activityText && (
                <span className={styles.activityText}> · {activityText}</span>
              )}
            </span>
          </div>
        </div>
      </div>

      <div className={styles.actions}>
        <button
          className={styles.iconButton}
          onClick={onClose}
          title="Close conversation"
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
  );
}
