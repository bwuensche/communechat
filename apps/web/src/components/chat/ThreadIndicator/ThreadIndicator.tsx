// Thread indicator component (F011)
// Shows reply count on parent messages in channel feed

import styles from "./ThreadIndicator.module.css";

interface ThreadIndicatorProps {
  threadId: string;
  replyCount: number;
  lastReplyAt: string | null;
  lastReplyAuthor?: {
    username: string;
    avatarUrl: string | null;
  };
  onClick: () => void;
}

export function ThreadIndicator({
  replyCount,
  lastReplyAt,
  lastReplyAuthor,
  onClick,
}: ThreadIndicatorProps) {
  // Format relative time
  const formatRelativeTime = (dateStr: string | null) => {
    if (!dateStr) return "";
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return "just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  };

  return (
    <button className={styles.indicator} onClick={onClick} type="button">
      <svg
        className={styles.icon}
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="currentColor"
      >
        <path d="M4 4h16v12H5.17L4 17.17V4m0-2c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2H4z" />
        <path d="M7 9h10v2H7V9zm0-3h10v2H7V6z" />
      </svg>
      <span className={styles.count}>
        {replyCount} {replyCount === 1 ? "reply" : "replies"}
      </span>
      {lastReplyAuthor && (
        <span className={styles.lastReply}>
          {lastReplyAuthor.avatarUrl ? (
            <img
              src={lastReplyAuthor.avatarUrl}
              alt={lastReplyAuthor.username}
              className={styles.avatar}
            />
          ) : (
            <span className={styles.avatarPlaceholder}>
              {lastReplyAuthor.username[0]?.toUpperCase() || "?"}
            </span>
          )}
          <span className={styles.lastReplyText}>
            {lastReplyAuthor.username}
            {lastReplyAt && (
              <span className={styles.time}>
                {formatRelativeTime(lastReplyAt)}
              </span>
            )}
          </span>
        </span>
      )}
      <span className={styles.viewText}>View thread</span>
    </button>
  );
}
