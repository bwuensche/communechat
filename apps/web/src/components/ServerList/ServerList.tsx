// Server list sidebar component

import { useEffect } from 'react';
import { useServerStore } from '../../stores/servers';
import { useDMStore } from '../../stores/dms';
import styles from './ServerList.module.css';

interface ServerListProps {
  onCreateClick: () => void;
  onDMClick: () => void;
  dmActive?: boolean;
}

export function ServerList({ onCreateClick, onDMClick, dmActive }: ServerListProps) {
  const { servers, currentServer, fetchServers, selectServer, loading } =
    useServerStore();
  const { getTotalUnreadCount } = useDMStore();

  const unreadDMCount = getTotalUnreadCount();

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
              currentServer?.id === server.id && !dmActive ? styles.active : ''
            }`}
            onClick={() => selectServer(server.id)}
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
          className={`${styles.dmButton} ${dmActive ? styles.active : ''}`}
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
            <circle cx="18" cy="6" r="4" stroke="currentColor" strokeWidth="2" />
          </svg>
          {unreadDMCount > 0 && (
            <span className={styles.dmBadge}>
              {unreadDMCount > 99 ? '99+' : unreadDMCount}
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
      </div>
    </aside>
  );
}
