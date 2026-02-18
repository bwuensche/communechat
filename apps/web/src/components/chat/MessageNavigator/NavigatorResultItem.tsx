// Navigator result item component (F046)

import { memo } from "react";
import DOMPurify from "dompurify";
import type { NavigatorResult } from "@commune/types";
import styles from "./MessageNavigator.module.css";

const PURIFY_CONFIG = { ALLOWED_TAGS: ["mark"], ALLOWED_ATTR: [] as string[] };

interface NavigatorResultItemProps {
  result: NavigatorResult;
  isSelected: boolean;
  showAvatar: boolean;
  showChannelBadge: boolean;
  onClick: () => void;
  onMouseEnter: () => void;
}

function formatRelativeTime(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay === 1) return "yesterday";
  if (diffDay < 7) {
    return date.toLocaleDateString([], { weekday: "short" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

export const NavigatorResultItem = memo(function NavigatorResultItem({
  result,
  isSelected,
  showAvatar,
  showChannelBadge,
  onClick,
  onMouseEnter,
}: NavigatorResultItemProps) {
  const { message, author, highlights, channelName } = result;

  const displayContent = highlights?.[0] || message.content.substring(0, 200);
  const useHighlightHtml = Boolean(highlights?.[0]);

  return (
    <div
      role="option"
      aria-selected={isSelected}
      className={`${styles.resultItem} ${isSelected ? styles.resultItemSelected : ""}`}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      tabIndex={-1}
    >
      {showAvatar && (
        <div className={styles.avatar}>
          {author.avatarUrl ? (
            <img
              src={author.avatarUrl}
              alt={author.displayName}
              className={styles.avatarImage}
            />
          ) : (
            <div className={styles.avatarPlaceholder}>
              {author.username[0]?.toUpperCase() || "?"}
            </div>
          )}
        </div>
      )}

      <div className={styles.resultContent}>
        <div className={styles.resultHeader}>
          <span className={styles.resultAuthor}>{author.displayName}</span>
          {showChannelBadge && channelName && (
            <span className={styles.channelBadge}>#{channelName}</span>
          )}
          <span className={styles.resultTime}>
            {formatRelativeTime(message.createdAt)}
          </span>
        </div>

        {useHighlightHtml ? (
          <div
            className={styles.resultSnippet}
            dangerouslySetInnerHTML={{
              __html: DOMPurify.sanitize(displayContent, PURIFY_CONFIG),
            }}
          />
        ) : (
          <div className={styles.resultSnippet}>{displayContent}</div>
        )}
      </div>
    </div>
  );
});
