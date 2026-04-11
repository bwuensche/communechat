// F020: Global Activity Log
// View all admin actions across the platform
// Enhanced with ActivityTimeline component

import { useEffect, useMemo, useState, useCallback } from "react";
import { useAdminStore } from "../stores/admin";
import {
  AdminLayout,
  ActivityTimeline,
  KeyboardShortcutsModal,
} from "../components/Admin";
import type { ActivityEvent, ActivityType } from "../components/Admin";
import { useKeyboardShortcuts } from "../hooks/useKeyboardShortcuts";
import { AdminActionType } from "@commune/types/admin";
import type { GlobalActivityLog } from "@commune/types/admin";
import styles from "../components/Admin/Admin.module.css";

// Map admin action types to ActivityTimeline types
const ACTION_TYPE_MAP: Record<string, ActivityType> = {
  USER_CREATED: "user_registered",
  USER_SUSPENDED: "user_banned",
  USER_UNSUSPENDED: "user_unbanned",
  USER_EMAIL_VERIFIED: "login",
  USER_EMAIL_VERIFIED_MANUALLY: "login",
  USER_PASSWORD_RESET_FORCED: "settings_changed",
  USER_DELETED: "user_banned",
  ADMIN_GRANTED: "role_assigned",
  ADMIN_REVOKED: "role_removed",
  SYSTEM_SETTING_CHANGED: "settings_changed",
  SERVER_DELETED: "server_deleted",
};

// Human-readable labels for action type filter dropdown
const ACTION_TYPE_LABELS: Record<string, string> = {
  [AdminActionType.USER_CREATED]: "User Created",
  [AdminActionType.USER_SUSPENDED]: "User Suspended",
  [AdminActionType.USER_UNSUSPENDED]: "User Unsuspended",
  [AdminActionType.USER_EMAIL_VERIFIED]: "Email Verified",
  [AdminActionType.USER_PASSWORD_RESET_FORCED]: "Password Reset Forced",
  [AdminActionType.USER_DELETED]: "User Deleted",
  [AdminActionType.ADMIN_GRANTED]: "Admin Granted",
  [AdminActionType.ADMIN_REVOKED]: "Admin Revoked",
  [AdminActionType.SYSTEM_SETTING_CHANGED]: "System Setting Changed",
};

function formatLogToCsv(log: GlobalActivityLog): string {
  const escape = (val: unknown): string => {
    const str = val == null ? "" : String(val);
    // Wrap in quotes if contains comma, quote, or newline
    if (str.includes(",") || str.includes('"') || str.includes("\n")) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [
    escape(log.id),
    escape(log.actionType),
    escape(log.targetType),
    escape(log.targetId),
    escape(log.actorId),
    escape(log.ipAddress),
    escape(
      typeof log.createdAt === "string"
        ? log.createdAt
        : (log.createdAt as Date).toISOString(),
    ),
  ].join(",");
}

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

  // Local filter state
  const [selectedActionType, setSelectedActionType] = useState<string>("");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [exportLoading, setExportLoading] = useState(false);

  useEffect(() => {
    fetchActivityLogs(0);
  }, []);

  // Re-fetch when filters change, reset to page 0
  const handleFilterChange = useCallback(
    (actionType: string, from: string, to: string) => {
      fetchActivityLogs(
        0,
        actionType || undefined,
        from || undefined,
        to || undefined,
      );
    },
    [fetchActivityLogs],
  );

  const handleActionTypeChange = useCallback(
    (e: React.ChangeEvent<HTMLSelectElement>) => {
      const value = e.target.value;
      setSelectedActionType(value);
      handleFilterChange(value, dateFrom, dateTo);
    },
    [dateFrom, dateTo, handleFilterChange],
  );

  const handleDateFromChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setDateFrom(value);
      handleFilterChange(selectedActionType, value, dateTo);
    },
    [selectedActionType, dateTo, handleFilterChange],
  );

  const handleDateToChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setDateTo(value);
      handleFilterChange(selectedActionType, dateFrom, value);
    },
    [selectedActionType, dateFrom, handleFilterChange],
  );

  const handleRefresh = useCallback(() => {
    fetchActivityLogs(
      activityPage,
      selectedActionType || undefined,
      dateFrom || undefined,
      dateTo || undefined,
    );
  }, [activityPage, selectedActionType, dateFrom, dateTo, fetchActivityLogs]);

  // Export helpers
  const handleExport = useCallback(
    async (format: "csv" | "json") => {
      setExportLoading(true);
      try {
        // Fetch up to 1000 logs with current filters
        const { api } = await import("../lib/rpc");
        const queryParams: Record<string, string> = {
          limit: "1000",
          offset: "0",
        };
        if (selectedActionType) queryParams.actionType = selectedActionType;
        if (dateFrom) queryParams.dateFrom = dateFrom;
        if (dateTo) queryParams.dateTo = dateTo;

        const response = await api.api.v1.admin.activity.$get({
          query: queryParams,
        });
        if (!response.ok) throw new Error("Failed to fetch logs for export");

        const data = (await response.json()) as unknown as {
          logs: GlobalActivityLog[];
          total: number;
        };

        let content: string;
        let mimeType: string;
        let filename: string;
        const timestamp = new Date()
          .toISOString()
          .slice(0, 19)
          .replace(/:/g, "-");

        if (format === "csv") {
          const header =
            "id,actionType,targetType,targetId,actorId,ipAddress,createdAt";
          const rows = data.logs.map(formatLogToCsv);
          content = [header, ...rows].join("\n");
          mimeType = "text/csv";
          filename = `activity-log-${timestamp}.csv`;
        } else {
          content = JSON.stringify(data.logs, null, 2);
          mimeType = "application/json";
          filename = `activity-log-${timestamp}.json`;
        }

        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        anchor.click();
        URL.revokeObjectURL(url);
      } catch (err) {
        console.error("Export failed:", err);
      } finally {
        setExportLoading(false);
      }
    },
    [selectedActionType, dateFrom, dateTo],
  );

  // Keyboard shortcuts - memoize to prevent infinite re-renders
  const keyboardShortcuts = useMemo(
    () => [
      {
        key: "refresh",
        combo: "r",
        description: "Refresh activity",
        category: "Actions",
        handler: handleRefresh,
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
      handleRefresh,
    ],
  );

  useKeyboardShortcuts({
    shortcuts: keyboardShortcuts,
  });

  // Transform activity logs to ActivityTimeline events
  // Timestamps include the local timezone abbreviation for clarity
  const timelineEvents: ActivityEvent[] = useMemo(() => {
    return activityLogs.map((log) => {
      const date =
        typeof log.createdAt === "string"
          ? new Date(log.createdAt)
          : log.createdAt;

      // Get short timezone name (e.g. "EST", "UTC")
      const tz = date
        .toLocaleTimeString("en-US", { timeZoneName: "short" })
        .split(" ")
        .pop();

      return {
        id: log.id,
        type: ACTION_TYPE_MAP[log.actionType] || "custom",
        // Append tz info as a suffix in ISO string for display downstream
        timestamp: log.createdAt,
        title:
          log.actionType
            .replace(/_/g, " ")
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase()) + (tz ? ` (${tz})` : ""),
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
      };
    });
  }, [activityLogs]);

  const handleEventClick = (event: ActivityEvent) => {
    console.log("Event clicked:", event);
  };

  return (
    <AdminLayout>
      <div>
        {/* Header row: title + action buttons */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            marginBottom: "var(--space-6)",
            gap: "var(--space-4)",
            flexWrap: "wrap",
          }}
        >
          <h1
            style={{
              fontFamily: "var(--font-display)",
              fontSize: "28px",
              margin: 0,
            }}
          >
            Activity Log
          </h1>
          <div
            style={{
              display: "flex",
              gap: "var(--space-2)",
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <button
              className={styles.button + " " + styles.secondary}
              onClick={() => handleExport("csv")}
              disabled={activityLoading || exportLoading}
              aria-label="Export logs as CSV"
            >
              Export CSV
            </button>
            <button
              className={styles.button + " " + styles.secondary}
              onClick={() => handleExport("json")}
              disabled={activityLoading || exportLoading}
              aria-label="Export logs as JSON"
            >
              Export JSON
            </button>
            <button
              className={styles.button + " " + styles.secondary}
              onClick={handleRefresh}
              disabled={activityLoading}
            >
              Refresh
              <kbd className={styles.kbdHint}>R</kbd>
            </button>
          </div>
        </div>

        {/* Filter bar */}
        <div
          style={{
            display: "flex",
            gap: "var(--space-3)",
            alignItems: "center",
            flexWrap: "wrap",
            marginBottom: "var(--space-6)",
            padding: "var(--space-4)",
            background: "var(--color-bg-elevated)",
            border: "1px solid var(--color-border-subtle)",
            borderRadius: "var(--radius-default)",
          }}
        >
          {/* Action type filter */}
          <label
            htmlFor="activity-action-type"
            style={{
              fontSize: "var(--text-sm)",
              color: "var(--color-text-secondary)",
              fontFamily: "var(--font-body)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            Action
          </label>
          <select
            id="activity-action-type"
            className={styles.formSelect}
            value={selectedActionType}
            onChange={handleActionTypeChange}
            disabled={activityLoading}
            aria-label="Filter by action type"
            style={{ minWidth: "180px" }}
          >
            <option value="">All Actions</option>
            {Object.values(AdminActionType).map((type) => (
              <option key={type} value={type}>
                {ACTION_TYPE_LABELS[type] ?? type}
              </option>
            ))}
          </select>

          {/* Date range */}
          <label
            htmlFor="activity-date-from"
            style={{
              fontSize: "var(--text-sm)",
              color: "var(--color-text-secondary)",
              fontFamily: "var(--font-body)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            From
          </label>
          <input
            id="activity-date-from"
            type="date"
            className={styles.formInput}
            value={dateFrom}
            onChange={handleDateFromChange}
            disabled={activityLoading}
            aria-label="Filter from date"
            style={{ width: "150px" }}
          />

          <label
            htmlFor="activity-date-to"
            style={{
              fontSize: "var(--text-sm)",
              color: "var(--color-text-secondary)",
              fontFamily: "var(--font-body)",
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            To
          </label>
          <input
            id="activity-date-to"
            type="date"
            className={styles.formInput}
            value={dateTo}
            onChange={handleDateToChange}
            disabled={activityLoading}
            aria-label="Filter to date"
            style={{ width: "150px" }}
          />

          {/* Clear filters */}
          {(selectedActionType || dateFrom || dateTo) && (
            <button
              className={styles.button + " " + styles.secondary}
              onClick={() => {
                setSelectedActionType("");
                setDateFrom("");
                setDateTo("");
                fetchActivityLogs(0);
              }}
              aria-label="Clear all filters"
              style={{ fontSize: "var(--text-sm)" }}
            >
              Clear
            </button>
          )}
        </div>

        {/* Error banner with dismiss button */}
        {activityError && (
          <div
            className={styles.error}
            role="alert"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <span>{activityError}</span>
            <button
              onClick={() => useAdminStore.setState({ activityError: null })}
              style={{
                background: "none",
                border: "none",
                color: "inherit",
                cursor: "pointer",
                padding: "var(--space-1)",
                fontSize: "var(--text-lg)",
                lineHeight: 1,
                opacity: 0.7,
              }}
              aria-label="Dismiss error"
            >
              ×
            </button>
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
              onClick={() => {
                const prevPage = Math.max(0, activityPage - 1);
                fetchActivityLogs(
                  prevPage,
                  selectedActionType || undefined,
                  dateFrom || undefined,
                  dateTo || undefined,
                );
              }}
              aria-label="Go to previous page"
            >
              Previous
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
              onClick={() => {
                const nextPage = activityPage + 1;
                fetchActivityLogs(
                  nextPage,
                  selectedActionType || undefined,
                  dateFrom || undefined,
                  dateTo || undefined,
                );
              }}
              aria-label="Go to next page"
            >
              Next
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
