// Audit Log Panel component (F017)

import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  useAuditStore,
  type AuditLogEntry,
  ACTION_TYPE_LABELS,
} from "../../../stores/audit";
import styles from "./AuditLogPanel.module.css";

interface AuditLogPanelProps {
  serverId: string;
  onClose: () => void;
}

export function AuditLogPanel({ serverId, onClose }: AuditLogPanelProps) {
  const { entries, loading, hasMore, fetchAuditLogs, loadMore } = useAuditStore(
    useShallow((s) => ({
      entries: s.entries,
      loading: s.loading,
      hasMore: s.hasMore,
      fetchAuditLogs: s.fetchAuditLogs,
      loadMore: s.loadMore,
    })),
  );
  const [selectedActionType, setSelectedActionType] = useState<string>("");

  const logs = entries.get(serverId) || [];
  const isLoading = loading.get(serverId) || false;
  const canLoadMore = hasMore.get(serverId) || false;

  useEffect(() => {
    fetchAuditLogs(serverId);
  }, [serverId, fetchAuditLogs]);

  const handleFilterChange = (actionType: string) => {
    setSelectedActionType(actionType);
    fetchAuditLogs(serverId, actionType ? { actionType } : undefined);
  };

  const handleLoadMore = () => {
    loadMore(serverId);
  };

  return (
    <div className={styles.panel}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerContent}>
          <h2 className={styles.title}>Audit Log</h2>
        </div>
        <button
          className={styles.closeButton}
          onClick={onClose}
          aria-label="Close audit log"
          type="button"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
          </svg>
        </button>
      </header>

      {/* Filters */}
      <div className={styles.filters}>
        <select
          value={selectedActionType}
          onChange={(e) => handleFilterChange(e.target.value)}
          className={styles.filterSelect}
        >
          <option value="">All Actions</option>
          <optgroup label="Roles">
            <option value="ROLE_CREATE">Role Created</option>
            <option value="ROLE_UPDATE">Role Updated</option>
            <option value="ROLE_DELETE">Role Deleted</option>
          </optgroup>
          <optgroup label="Members">
            <option value="MEMBER_ROLES_UPDATE">Member Roles Updated</option>
            <option value="MEMBER_NICKNAME_UPDATE">Nickname Changed</option>
            <option value="MEMBER_KICK">Member Kicked</option>
            <option value="MEMBER_BAN">Member Banned</option>
          </optgroup>
          <optgroup label="Channels">
            <option value="CHANNEL_CREATE">Channel Created</option>
            <option value="CHANNEL_UPDATE">Channel Updated</option>
            <option value="CHANNEL_DELETE">Channel Deleted</option>
          </optgroup>
          <optgroup label="Messages">
            <option value="MESSAGE_PIN">Message Pinned</option>
            <option value="MESSAGE_UNPIN">Message Unpinned</option>
            <option value="MESSAGE_DELETE_MOD">Message Deleted</option>
          </optgroup>
        </select>
      </div>

      {/* Content */}
      <div className={styles.logsContainer}>
        {isLoading && logs.length === 0 ? (
          <div className={styles.loadingState}>
            <div className={styles.spinner} />
            <p>Loading audit logs...</p>
          </div>
        ) : logs.length === 0 ? (
          <div className={styles.emptyState}>
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="currentColor"
              opacity="0.3"
            >
              <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z" />
            </svg>
            <p className={styles.emptyText}>No audit logs found</p>
            <p className={styles.emptyHint}>
              Actions like role changes, member updates, and channel
              modifications will appear here
            </p>
          </div>
        ) : (
          <>
            {logs.map((entry) => (
              <AuditLogItem key={entry.id} entry={entry} />
            ))}
            {canLoadMore && (
              <button
                className={styles.loadMoreButton}
                onClick={handleLoadMore}
                disabled={isLoading}
              >
                {isLoading ? "Loading..." : "Load More"}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

interface AuditLogItemProps {
  entry: AuditLogEntry;
}

function AuditLogItem({ entry }: AuditLogItemProps) {
  const [expanded, setExpanded] = useState(false);

  const actionLabel = ACTION_TYPE_LABELS[entry.actionType] || entry.actionType;
  const timestamp = new Date(entry.createdAt);
  const relativeTime = getRelativeTime(timestamp);

  return (
    <div className={styles.logItem}>
      <div className={styles.logHeader} onClick={() => setExpanded(!expanded)}>
        {/* Actor avatar */}
        <div className={styles.actorAvatar}>
          {entry.actor.avatarUrl ? (
            <img
              src={entry.actor.avatarUrl}
              alt={entry.actor.username}
              className={styles.avatar}
            />
          ) : (
            <div className={styles.avatarPlaceholder}>
              {(entry.actor.username[0] ?? "?").toUpperCase()}
            </div>
          )}
        </div>

        {/* Action info */}
        <div className={styles.logInfo}>
          <div className={styles.logAction}>
            <span className={styles.actorName}>
              {entry.actor.displayName || entry.actor.username}
            </span>
            <span className={styles.actionType}>{actionLabel}</span>
            {entry.target && (
              <>
                <span className={styles.targetSeparator}>→</span>
                <span className={styles.targetName}>
                  {entry.target.name ||
                    entry.target.username ||
                    entry.target.id}
                </span>
              </>
            )}
          </div>
          <div className={styles.logMeta}>
            <span
              className={styles.timestamp}
              title={timestamp.toLocaleString()}
            >
              {relativeTime}
            </span>
          </div>
        </div>

        {/* Expand button */}
        {entry.changes && (
          <button className={styles.expandButton} type="button">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="currentColor"
              style={{
                transform: expanded ? "rotate(180deg)" : "rotate(0deg)",
                transition: "transform 0.2s",
              }}
            >
              <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6 1.41-1.41z" />
            </svg>
          </button>
        )}
      </div>

      {/* Expanded details */}
      {expanded && entry.changes && (
        <div className={styles.logDetails}>
          {entry.changes.before && (
            <div className={styles.changeSection}>
              <span className={styles.changeLabel}>Before:</span>
              <pre className={styles.changeContent}>
                {formatChanges(entry.changes.before)}
              </pre>
            </div>
          )}
          {entry.changes.after && (
            <div className={styles.changeSection}>
              <span className={styles.changeLabel}>After:</span>
              <pre className={styles.changeContent}>
                {formatChanges(entry.changes.after)}
              </pre>
            </div>
          )}
          {entry.reason && (
            <div className={styles.reasonSection}>
              <span className={styles.reasonLabel}>Reason:</span>
              <span className={styles.reasonText}>{entry.reason}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function getRelativeTime(date: Date): string {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHour / 24);

  if (diffSec < 60) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  if (diffHour < 24) return `${diffHour}h ago`;
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString();
}

function formatChanges(changes: Record<string, unknown>): string {
  return Object.entries(changes)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join("\n");
}

export default AuditLogPanel;
