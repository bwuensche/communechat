// Navigator filter bar component (F046)

import type { NavigatorFilter } from "@commune/types";
import styles from "./MessageNavigator.module.css";

interface NavigatorFilterBarProps {
  filters: NavigatorFilter;
  onRemoveFilter: (key: "authorId" | "channelId" | "query") => void;
}

export function NavigatorFilterBar({
  filters,
  onRemoveFilter,
}: NavigatorFilterBarProps) {
  const hasFilters = filters.authorId || filters.channelId;

  if (!hasFilters) return null;

  return (
    <div className={styles.filterBar}>
      {filters.authorId && filters.authorName && (
        <span className={styles.filterPill}>
          @{filters.authorName}
          <button
            type="button"
            className={styles.pillRemove}
            onClick={() => onRemoveFilter("authorId")}
            aria-label={`Remove author filter for ${filters.authorName}`}
          >
            &times;
          </button>
        </span>
      )}
      {filters.channelId && filters.channelName && (
        <span className={styles.filterPill}>
          #{filters.channelName}
          <button
            type="button"
            className={styles.pillRemove}
            onClick={() => onRemoveFilter("channelId")}
            aria-label={`Remove channel filter for ${filters.channelName}`}
          >
            &times;
          </button>
        </span>
      )}
    </div>
  );
}
