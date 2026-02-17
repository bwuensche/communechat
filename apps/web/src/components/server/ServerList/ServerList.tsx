// Server list sidebar component

import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useServerStore } from "../../../stores/servers";
import { useDMStore } from "../../../stores/dms";
import { useAuthStore } from "../../../stores/auth";
import styles from "./ServerList.module.css";

interface ServerListProps {
  onCreateClick: () => void;
  onDMClick: () => void;
  onUserSettingsClick?: () => void;
  onServerSelect: (serverId: string) => void;
  dmActive?: boolean;
}

export function ServerList({
  onCreateClick,
  onDMClick,
  onUserSettingsClick,
  onServerSelect,
  dmActive,
}: ServerListProps) {
  const { servers, currentServer, fetchServers, loading } = useServerStore();
  const { getTotalUnreadCount } = useDMStore();
  const { user, logout } = useAuthStore();
  const navigate = useNavigate();

  const unreadDMCount = getTotalUnreadCount();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  useEffect(() => {
    fetchServers();
  }, [fetchServers]);

  return (
    <aside className={styles.sidebar}>
      <div className={styles.serverList}>
        {servers.map((server) => (
          <button
            key={server.id}
            className={`${styles.serverItem} ${
              currentServer?.id === server.id && !dmActive ? styles.active : ""
            }`}
            onClick={() => onServerSelect(server.id)}
            title={server.name}
            disabled={loading}
          >
            {server.iconUrl ? (
              <img
                src={server.iconUrl}
                alt={server.name}
                className={styles.serverIcon}
              />
            ) : (
              <div className={styles.serverIconPlaceholder}>
                {server.name.charAt(0).toUpperCase()}
              </div>
            )}
          </button>
        ))}

        <div className={styles.divider} />

        {/* DM Button */}
        <button
          className={`${styles.dmButton} ${dmActive ? styles.active : ""}`}
          onClick={onDMClick}
          title="Direct Messages"
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path
              d="M20 12V16C20 17.1046 19.1046 18 18 18H14L10 22V18H6C4.89543 18 4 17.1046 4 16V8C4 6.89543 4.89543 6 6 6H12"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx="18"
              cy="6"
              r="4"
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
          {unreadDMCount > 0 && (
            <span className={styles.dmBadge}>
              {unreadDMCount > 99 ? "99+" : unreadDMCount}
            </span>
          )}
        </button>

        <button
          className={styles.addServer}
          onClick={onCreateClick}
          title="Create a server"
        >
          <span className={styles.addIcon}>+</span>
        </button>

        {/* Admin Dashboard Button (F020) */}
        {user?.isGlobalAdmin && (
          <button
            className={styles.adminButton}
            onClick={() => navigate("/admin")}
            title="Admin Dashboard"
            aria-label="Admin Dashboard"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
            </svg>
          </button>
        )}

        {/* User Settings Button (F018) */}
        {onUserSettingsClick && (
          <button
            className={styles.settingsButton}
            onClick={onUserSettingsClick}
            title="User Settings"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
        )}

        {/* Logout Button */}
        <button
          className={styles.logoutButton}
          onClick={handleLogout}
          title="Sign Out"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
        </button>
      </div>
    </aside>
  );
}
