import type { TimelineBlock as TimelineBlockType } from "@commune/types";
import styles from "./ComponentBlocks.module.css";

interface TimelineBlockProps {
  block: TimelineBlockType;
  messageId: string;
  channelId: string;
}

function getDotClass(status?: string): string {
  switch (status) {
    case "success":
      return styles.timelineDotSuccess ?? "";
    case "error":
      return styles.timelineDotError ?? "";
    case "warning":
      return styles.timelineDotWarning ?? "";
    case "info":
      return styles.timelineDotInfo ?? "";
    case "active":
      return styles.timelineDotActive ?? "";
    default:
      return styles.timelineDotPending ?? "";
  }
}

export function TimelineBlock({ block }: TimelineBlockProps) {
  const events =
    block.direction === "desc" ? [...block.events].reverse() : block.events;

  return (
    <div>
      {block.title && <div className={styles.timelineTitle}>{block.title}</div>}
      <div className={styles.timelineBlock}>
        {events.map((event, i) => (
          <div
            key={i}
            className={`${styles.timelineEvent} ${block.compact ? styles.timelineEventCompact : ""}`}
          >
            <div
              className={`${styles.timelineDot} ${getDotClass(event.status)}`}
            />
            {event.timestamp && (
              <div className={styles.timelineTime}>{event.timestamp}</div>
            )}
            <div className={styles.timelineLabel}>{event.label}</div>
            {event.description && (
              <div className={styles.timelineDesc}>{event.description}</div>
            )}
            {event.actor && (
              <div className={styles.timelineActor}>{event.actor}</div>
            )}
            {event.tags && event.tags.length > 0 && (
              <div className={styles.timelineTags}>
                {event.tags.map((tag, j) => (
                  <span key={j} className={styles.timelineTag}>
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </div>
        ))}
        {block.showLiveCursor && (
          <div className={styles.timelineLiveCursor}>
            <span className={styles.timelineLiveLabel}>
              {block.liveCursorLabel ?? "live"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
