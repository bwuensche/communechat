/**
 * Mini Activity Feed Component
 * Compact widget showing recent admin actions
 *
 * @example
 * <MiniActivityFeed logs={activityLogs} />
 */

import { memo } from "react";
import styles from "./Visualizations.module.css";

// ============================================================================
// Types
// ============================================================================

interface ActivityLog {
  id: string;
  actionType: string;
  targetType?: string;
  targetId?: string;
  createdAt: string | Date;
  performedBy?: {
    id: string;
    username: string;
  };
}

interface MiniActivityFeedProps {
  /** Activity logs to display */
  logs: ActivityLog[];
  /** Maximum items to show */
  maxItems?: number;
  /** Link to full activity log */
  viewAllHref?: string;
  /** Additional class name */
  className?: string;
}

// ============================================================================
// Config
// ============================================================================

const ACTION_STYLES: Record<string, { icon: string; color: string }> = {
  USER_CREATED: { icon: "✨", color: "var(--color-success-500)" },
  USER_SUSPENDED: { icon: "🚫", color: "var(--color-error-500)" },
  USER_UNSUSPENDED: { icon: "✅", color: "var(--color-success-500)" },
  USER_EMAIL_VERIFIED: { icon: "📧", color: "var(--color-info-500)" },
  USER_EMAIL_VERIFIED_MANUALLY: { icon: "📧", color: "var(--color-info-500)" },
  USER_PASSWORD_RESET_FORCED: { icon: "🔐", color: "var(--color-warning-500)" },
  USER_DELETED: { icon: "🗑️", color: "var(--color-error-500)" },
  ADMIN_GRANTED: { icon: "👑", color: "var(--color-primary-500)" },
  ADMIN_REVOKED: { icon: "👤", color: "var(--color-warning-500)" },
  SERVER_DELETED: { icon: "🖥️", color: "var(--color-error-500)" },
  SYSTEM_SETTING_CHANGED: { icon: "⚙️", color: "var(--color-text-secondary)" },
};

const DEFAULT_STYLE = { icon: "📋", color: "var(--color-text-secondary)" };

// ============================================================================
// Helper Functions
// ============================================================================

function formatRelativeTime(date: Date | string): string {
  const now = new Date();
  const then = new Date(date);
  const diffMs = now.getTime() - then.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;
  return then.toLocaleDateString();
}

function formatActionType(type: string): string {
  return type
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

// ============================================================================
// Component
// ============================================================================

export const MiniActivityFeed = memo(function MiniActivityFeed({
  logs,
  maxItems = 5,
  viewAllHref = "/admin/activity",
  className = "",
}: MiniActivityFeedProps) {
  const visibleLogs = logs.slice(0, maxItems);

  return (
    <div className={`${styles.activityFeed} ${className}`}>
      {/* Header */}
      <div className={styles.activityFeedHeader}>
        <h3 className={styles.activityFeedTitle}>Recent Activity</h3>
        <span className={styles.activityFeedSubtitle}>
          Last {maxItems} actions
        </span>
      </div>

      {/* Activity items */}
      <div className={styles.activityFeedList}>
        {visibleLogs.length > 0 ? (
          visibleLogs.map((log, index) => {
            const style = ACTION_STYLES[log.actionType] || DEFAULT_STYLE;

            return (
              <div
                key={log.id}
                className={styles.activityFeedItem}
                style={{ animationDelay: `${index * 80}ms` }}
              >
                {/* Icon */}
                <div
                  className={styles.activityFeedIcon}
                  style={{ backgroundColor: `${style.color}22` }}
                >
                  {style.icon}
                </div>

                {/* Content */}
                <div className={styles.activityFeedContent}>
                  <div className={styles.activityFeedAction}>
                    {formatActionType(log.actionType)}
                  </div>
                  {log.targetType && (
                    <div className={styles.activityFeedTarget}>
                      {log.targetType}: {log.targetId?.slice(0, 8)}...
                    </div>
                  )}
                </div>

                {/* Timestamp */}
                <div className={styles.activityFeedTime}>
                  {formatRelativeTime(log.createdAt)}
                </div>
              </div>
            );
          })
        ) : (
          <div className={styles.activityFeedEmpty}>No recent activity</div>
        )}
      </div>

      {/* View all link */}
      <div className={styles.activityFeedFooter}>
        <a href={viewAllHref} className={styles.activityFeedLink}>
          View all activity →
        </a>
      </div>
    </div>
  );
});

export default MiniActivityFeed;
