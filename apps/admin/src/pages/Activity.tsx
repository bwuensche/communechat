// F020: Global Activity Log
// View all admin actions across the platform
// Enhanced with ActivityTimeline component

import { useEffect, useMemo } from "react";
import { useAdminStore } from "../stores/admin";
import {
  AdminLayout,
  ActivityTimeline,
  KeyboardShortcutsModal,
} from "../components/Admin";
import type { ActivityEvent, ActivityType } from "../components/Admin";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import styles from "../components/Admin/Admin.module.css";

// Map admin action types to ActivityTimeline types
const ACTION_TYPE_MAP: Record<string, ActivityType> = {
  USER_CREATED: "user_registered",
  USER_SUSPENDED: "user_banned",
  USER_UNSUSPENDED: "user_unbanned",
  USER_EMAIL_VERIFIED: "login",
  USER_PASSWORD_RESET_FORCED: "settings_changed",
  USER_DELETED: "user_banned",
  ADMIN_GRANTED: "role_assigned",
  ADMIN_REVOKED: "role_removed",
  SYSTEM_SETTING_CHANGED: "settings_changed",
};

export function AdminActivity() {
  const {
    activityLogs,
    activityTotal,
    activityLoading,
    activityError,
    activityPage,
    activityPageSize,
    setActivityPage,
    fetchActivityLogs,
  } = useAdminStore();

  useEffect(() => {
    fetchActivityLogs(0);
  }, []);

  // Keyboard shortcuts - memoize to prevent infinite re-renders
  const keyboardShortcuts = useMemo(
    () => [
      {
        key: "refresh",
        combo: "r",
        description: "Refresh activity",
        category: "Actions",
        handler: () => {
          fetchActivityLogs(activityPage);
        },
      },
      {
        key: "first-page",
        combo: "shift+arrowleft",
        description: "First page",
        category: "Navigation",
        handler: () => {
          setActivityPage(0);
        },
      },
      {
        key: "prev-page",
        combo: "arrowleft",
        description: "Previous page",
        category: "Navigation",
        handler: () => {
          if (activityPage > 0) {
            setActivityPage(activityPage - 1);
          }
        },
      },
      {
        key: "next-page",
        combo: "arrowright",
        description: "Next page",
        category: "Navigation",
        handler: () => {
          if (activityPage < Math.ceil(activityTotal / activityPageSize) - 1) {
            setActivityPage(activityPage + 1);
          }
        },
      },
    ],
    [
      activityPage,
      activityTotal,
      activityPageSize,
      setActivityPage,
      fetchActivityLogs,
    ],
  );

  useKeyboardShortcuts({
    shortcuts: keyboardShortcuts,
  });

  // Transform activity logs to ActivityTimeline events
  const timelineEvents: ActivityEvent[] = useMemo(() => {
    return activityLogs.map((log) => ({
      id: log.id,
      type: ACTION_TYPE_MAP[log.actionType] || "custom",
      timestamp: log.createdAt,
      title: log.actionType
        .replace(/_/g, " ")
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase()),
      description: log.metadata?.reason as string | undefined,
      metadata: {
        ...(log.targetType && { target: log.targetType }),
        ...(log.ipAddress && { ipAddress: log.ipAddress }),
        ...Object.fromEntries(
          Object.entries(log.metadata || {}).filter(
            ([key]) => key !== "reason",
          ),
        ),
      },
    }));
  }, [activityLogs]);

  const handleEventClick = (event: ActivityEvent) => {
    console.log("Event clicked:", event);
  };

  return (
    <AdminLayout>
      <div>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "var(--space-8)",
          }}
        >
          <h1 style={{ fontFamily: "var(--font-display)", fontSize: "28px" }}>
            Activity Log
          </h1>
          <div
            style={{
              display: "flex",
              gap: "var(--space-2)",
              alignItems: "center",
            }}
          >
            <button
              className={styles.button + " " + styles.secondary}
              onClick={() => fetchActivityLogs(activityPage)}
              disabled={activityLoading}
            >
              Refresh
              <kbd
                style={{
                  marginLeft: "var(--space-2)",
                  opacity: 0.7,
                  fontSize: "10px",
                  padding: "2px 4px",
                  background: "rgba(0,0,0,0.2)",
                  borderRadius: "3px",
                }}
              >
                R
              </kbd>
            </button>
          </div>
        </div>

        {activityError && (
          <div className={styles.error} role="alert">
            {activityError}
          </div>
        )}

        {/* Activity Timeline */}
        <ActivityTimeline
          events={timelineEvents}
          onEventClick={handleEventClick}
          loading={activityLoading && !activityLogs.length}
          emptyMessage="No activity recorded"
          groupByTime={true}
          initialLimit={50}
        />

        {/* Pagination */}
        {activityLogs.length > 0 && (
          <nav
            aria-label="Activity pagination"
            style={{
              display: "flex",
              gap: "var(--space-4)",
              justifyContent: "center",
              marginTop: "var(--space-8)",
              paddingTop: "var(--space-6)",
              borderTop: "1px solid var(--color-border-subtle)",
            }}
          >
            <button
              className={styles.button + " " + styles.secondary}
              disabled={activityPage === 0 || activityLoading}
              onClick={() => setActivityPage(Math.max(0, activityPage - 1))}
              aria-label="Go to previous page"
            >
              ← Previous
              <kbd
                style={{
                  marginLeft: "var(--space-2)",
                  opacity: 0.5,
                  fontSize: "9px",
                }}
              >
                ←
              </kbd>
            </button>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: "var(--text-sm)",
                color: "var(--color-text-secondary)",
              }}
              aria-live="polite"
              aria-atomic="true"
            >
              Page {activityPage + 1} of{" "}
              {Math.ceil(activityTotal / activityPageSize)}
              <span
                style={{
                  marginLeft: "var(--space-2)",
                  color: "var(--color-text-muted)",
                }}
              >
                ({activityTotal} total)
              </span>
            </div>
            <button
              className={styles.button + " " + styles.secondary}
              disabled={
                activityPage >=
                  Math.ceil(activityTotal / activityPageSize) - 1 ||
                activityLoading
              }
              onClick={() => setActivityPage(activityPage + 1)}
              aria-label="Go to next page"
            >
              Next →
              <kbd
                style={{
                  marginLeft: "var(--space-2)",
                  opacity: 0.5,
                  fontSize: "9px",
                }}
              >
                →
              </kbd>
            </button>
          </nav>
        )}

        {/* Keyboard Shortcuts Modal */}
        <KeyboardShortcutsModal />
      </div>
    </AdminLayout>
  );
}
