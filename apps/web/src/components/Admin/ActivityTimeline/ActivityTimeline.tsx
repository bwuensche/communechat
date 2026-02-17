/**
 * Activity Timeline Component
 * Vertical timeline showing chronological activity events
 *
 * @example
 * <ActivityTimeline
 *   events={activityEvents}
 *   onEventClick={(event) => console.log(event)}
 * />
 */

import { useState, useMemo, memo, ReactNode } from "react";
import { UserAvatar } from "../../profile";
import styles from "./ActivityTimeline.module.css";

// ============================================================================
// Types
// ============================================================================

export type ActivityType =
  | "user_registered"
  | "user_banned"
  | "user_unbanned"
  | "message_sent"
  | "message_deleted"
  | "channel_created"
  | "channel_deleted"
  | "server_created"
  | "server_deleted"
  | "role_assigned"
  | "role_removed"
  | "settings_changed"
  | "login"
  | "logout"
  | "file_uploaded"
  | "reaction_added"
  | "custom";

export interface ActivityEvent {
  id: string;
  type: ActivityType;
  timestamp: string | Date;
  title: string;
  description?: string;
  user?: {
    id: string;
    username: string;
    avatarUrl?: string | null;
  };
  metadata?: Record<string, unknown>;
  icon?: ReactNode;
}

interface ActivityTimelineProps {
  /** Events to display */
  events: ActivityEvent[];
  /** Click handler for events */
  onEventClick?: (event: ActivityEvent) => void;
  /** Whether to group events by time */
  groupByTime?: boolean;
  /** Maximum events to show initially */
  initialLimit?: number;
  /** Loading state */
  loading?: boolean;
  /** Empty state message */
  emptyMessage?: string;
}

interface TimeGroup {
  label: string;
  events: ActivityEvent[];
}

// ============================================================================
// Constants
// ============================================================================

const ACTIVITY_COLORS: Record<ActivityType, string> = {
  user_registered: "var(--color-status-success)",
  user_banned: "var(--color-status-error)",
  user_unbanned: "var(--color-status-success)",
  message_sent: "var(--color-primary-500)",
  message_deleted: "var(--color-status-warning)",
  channel_created: "var(--color-status-info)",
  channel_deleted: "var(--color-status-warning)",
  server_created: "var(--color-status-info)",
  server_deleted: "var(--color-status-error)",
  role_assigned: "var(--color-primary-400)",
  role_removed: "var(--color-text-muted)",
  settings_changed: "var(--color-text-secondary)",
  login: "var(--color-status-success)",
  logout: "var(--color-text-muted)",
  file_uploaded: "var(--color-primary-500)",
  reaction_added: "var(--color-status-warning)",
  custom: "var(--color-text-secondary)",
};

const ACTIVITY_ICONS: Record<ActivityType, string> = {
  user_registered: "👤",
  user_banned: "🚫",
  user_unbanned: "✅",
  message_sent: "💬",
  message_deleted: "🗑️",
  channel_created: "📁",
  channel_deleted: "📁",
  server_created: "🏠",
  server_deleted: "🏚️",
  role_assigned: "🏷️",
  role_removed: "🏷️",
  settings_changed: "⚙️",
  login: "🔓",
  logout: "🔒",
  file_uploaded: "📎",
  reaction_added: "❤️",
  custom: "📌",
};

// ============================================================================
// Helper Functions
// ============================================================================

function getTimeGroup(date: Date): string {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const thisWeek = new Date(today);
  thisWeek.setDate(thisWeek.getDate() - 7);
  const thisMonth = new Date(today);
  thisMonth.setDate(thisMonth.getDate() - 30);

  if (date >= today) {
    return "Today";
  } else if (date >= yesterday) {
    return "Yesterday";
  } else if (date >= thisWeek) {
    return "This Week";
  } else if (date >= thisMonth) {
    return "This Month";
  } else {
    return "Older";
  }
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function formatFullDate(date: Date): string {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function groupEventsByTime(events: ActivityEvent[]): TimeGroup[] {
  const groups: Map<string, ActivityEvent[]> = new Map();
  const groupOrder = ["Today", "Yesterday", "This Week", "This Month", "Older"];

  events.forEach((event) => {
    const date =
      typeof event.timestamp === "string"
        ? new Date(event.timestamp)
        : event.timestamp;
    const group = getTimeGroup(date);

    if (!groups.has(group)) {
      groups.set(group, []);
    }
    groups.get(group)!.push(event);
  });

  return groupOrder
    .filter((label) => groups.has(label))
    .map((label) => ({
      label,
      events: groups.get(label)!,
    }));
}

// ============================================================================
// Sub-Components
// ============================================================================

interface TimelineEventProps {
  event: ActivityEvent;
  index: number;
  onClick?: (event: ActivityEvent) => void;
}

const TimelineEvent = memo(function TimelineEvent({
  event,
  index,
  onClick,
}: TimelineEventProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const date =
    typeof event.timestamp === "string"
      ? new Date(event.timestamp)
      : event.timestamp;
  const color = ACTIVITY_COLORS[event.type] || ACTIVITY_COLORS.custom;
  const icon =
    event.icon || ACTIVITY_ICONS[event.type] || ACTIVITY_ICONS.custom;

  const handleClick = () => {
    if (event.description || event.metadata) {
      setIsExpanded(!isExpanded);
    }
    onClick?.(event);
  };

  const hasExpandableContent =
    !!event.description ||
    (event.metadata && Object.keys(event.metadata).length > 0);

  return (
    <div
      className={`${styles.event} ${hasExpandableContent ? styles.expandable : ""} ${isExpanded ? styles.expanded : ""}`}
      style={{ animationDelay: `${index * 50}ms` }}
    >
      {/* Timeline node */}
      <div className={styles.nodeContainer}>
        <div className={styles.node} style={{ backgroundColor: color }}>
          <span className={styles.nodeIcon}>{icon}</span>
        </div>
        <div className={styles.line} />
      </div>

      {/* Event content */}
      <div
        className={styles.content}
        onClick={handleClick}
        role={hasExpandableContent ? "button" : undefined}
        tabIndex={hasExpandableContent ? 0 : undefined}
        onKeyDown={(e) => {
          if (hasExpandableContent && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            handleClick();
          }
        }}
      >
        <div className={styles.header}>
          <div className={styles.titleRow}>
            <span className={styles.title}>{event.title}</span>
            {hasExpandableContent && (
              <span className={styles.expandIcon}>
                <ChevronIcon direction={isExpanded ? "up" : "down"} />
              </span>
            )}
          </div>
          <span className={styles.time}>{formatTime(date)}</span>
        </div>

        {/* User info */}
        {event.user && (
          <div className={styles.user}>
            <UserAvatar
              userId={event.user.id}
              name={event.user.username}
              src={event.user.avatarUrl}
              size="xs"
            />
            <span className={styles.username}>{event.user.username}</span>
          </div>
        )}

        {/* Expandable description */}
        {isExpanded && event.description && (
          <p className={styles.description}>{event.description}</p>
        )}

        {/* Expandable metadata */}
        {isExpanded &&
          event.metadata &&
          Object.keys(event.metadata).length > 0 && (
            <div className={styles.metadata}>
              {Object.entries(event.metadata).map(([key, value]) => (
                <div key={key} className={styles.metaItem}>
                  <span className={styles.metaKey}>{key}:</span>
                  <span className={styles.metaValue}>{String(value)}</span>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  );
});

function ChevronIcon({ direction }: { direction: "up" | "down" }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      style={{ transform: direction === "up" ? "rotate(180deg)" : undefined }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

// ============================================================================
// Main Component
// ============================================================================

export const ActivityTimeline = memo(function ActivityTimeline({
  events,
  onEventClick,
  groupByTime = true,
  initialLimit = 20,
  loading = false,
  emptyMessage = "No activity to display",
}: ActivityTimelineProps) {
  const [showAll, setShowAll] = useState(false);

  const displayedEvents = useMemo(() => {
    if (showAll) return events;
    return events.slice(0, initialLimit);
  }, [events, showAll, initialLimit]);

  const timeGroups = useMemo(() => {
    if (!groupByTime) {
      return [{ label: "", events: displayedEvents }];
    }
    return groupEventsByTime(displayedEvents);
  }, [displayedEvents, groupByTime]);

  const hasMore = events.length > initialLimit && !showAll;

  if (loading) {
    return (
      <div className={styles.timeline}>
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className={styles.event}
            style={{ animationDelay: `${i * 50}ms` }}
          >
            <div className={styles.nodeContainer}>
              <div className={`${styles.node} ${styles.skeleton}`} />
              <div className={styles.line} />
            </div>
            <div className={styles.content}>
              <div className={`${styles.skeletonTitle}`} />
              <div className={`${styles.skeletonUser}`} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (events.length === 0) {
    return (
      <div className={styles.empty}>
        <span className={styles.emptyIcon}>📭</span>
        <p className={styles.emptyText}>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className={styles.timeline}>
      {timeGroups.map((group, groupIndex) => (
        <div key={group.label || groupIndex} className={styles.group}>
          {group.label && (
            <div className={styles.groupHeader}>
              <span className={styles.groupLabel}>{group.label}</span>
              <span className={styles.groupCount}>{group.events.length}</span>
            </div>
          )}

          <div className={styles.events}>
            {group.events.map((event, eventIndex) => (
              <TimelineEvent
                key={event.id}
                event={event}
                index={groupIndex * 10 + eventIndex}
                onClick={onEventClick}
              />
            ))}
          </div>
        </div>
      ))}

      {hasMore && (
        <button
          className={styles.showMore}
          onClick={() => setShowAll(true)}
          type="button"
        >
          Show {events.length - initialLimit} more events
        </button>
      )}
    </div>
  );
});

// Export utility functions for testing
export { getTimeGroup, groupEventsByTime, formatTime, formatFullDate };
export default ActivityTimeline;
