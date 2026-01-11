// Server list sidebar component

import { useEffect, useState } from 'react';
import { useServerStore } from '../../stores/servers';
import styles from './ServerList.module.css';

interface ServerListProps {
  onCreateClick: () => void;
}

export function ServerList({ onCreateClick }: ServerListProps) {
  const { servers, currentServer, fetchServers, selectServer, loading } =
    useServerStore();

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
              currentServer?.id === server.id ? styles.active : ''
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
