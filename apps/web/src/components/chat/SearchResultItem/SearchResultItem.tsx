// Search result item component (F010)

import DOMPurify from "dompurify";
import type { SearchResult } from "../../../stores/search";
import styles from "./SearchResultItem.module.css";

const SEARCH_PURIFY_CONFIG = {
  ALLOWED_TAGS: ["mark"],
  ALLOWED_ATTR: [] as string[],
};

interface SearchResultItemProps {
  result: SearchResult;
  onClick: () => void;
}

export function SearchResultItem({ result, onClick }: SearchResultItemProps) {
  const { message, highlights, channel, author } = result;

  // Format timestamp
  const createdAt = new Date(message.createdAt);
  const now = new Date();
  const diffMs = now.getTime() - createdAt.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  let formattedTime: string;
  if (diffDays === 0) {
    formattedTime = createdAt.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } else if (diffDays < 7) {
    formattedTime = createdAt.toLocaleDateString([], {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } else {
    formattedTime = createdAt.toLocaleDateString([], {
      month: "short",
      day: "numeric",
      year:
        createdAt.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
    });
  }

  // Get first highlight or truncated content
  const rawHighlight = highlights[0] || message.content.substring(0, 200);
  const displayHighlight = DOMPurify.sanitize(
    rawHighlight,
    SEARCH_PURIFY_CONFIG,
  );

  return (
    <button type="button" className={styles.resultItem} onClick={onClick}>
      {/* Avatar */}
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

      {/* Content */}
      <div className={styles.content}>
        {/* Header row */}
        <div className={styles.header}>
          <span className={styles.author}>{author.displayName}</span>
          <span className={styles.channel}>
            <svg
              className={styles.channelIcon}
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="currentColor"
            >
              <path
                d="M5.88 4.12L13.76 12l-7.88 7.88L8 22l10-10L8 2 5.88 4.12z"
                opacity="0.5"
              />
            </svg>
            {channel.name}
          </span>
          <span className={styles.timestamp}>{formattedTime}</span>
        </div>

        {/* Highlighted snippet */}
        <div
          className={styles.snippet}
          dangerouslySetInnerHTML={{ __html: displayHighlight }}
        />

        {/* Additional highlights preview */}
        {highlights.length > 1 && (
          <div className={styles.moreHighlights}>
            +{highlights.length - 1} more match
            {highlights.length > 2 ? "es" : ""}
          </div>
        )}
      </div>

      {/* Jump indicator */}
      <div className={styles.jumpIndicator}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
          <path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z" />
        </svg>
      </div>
    </button>
  );
}
