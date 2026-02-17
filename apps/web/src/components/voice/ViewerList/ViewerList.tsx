// Stream viewer list component (F014)

import { useStreamStore } from "../../../stores/stream";
import styles from "./ViewerList.module.css";

export function ViewerList() {
  const { currentStream, viewers, viewerCount } = useStreamStore();

  if (!currentStream) {
    return null;
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.title}>Viewers</span>
        <span className={styles.count}>{viewerCount}</span>
      </div>

      <div className={styles.list}>
        {/* Streamer */}
        <div className={`${styles.viewer} ${styles.streamer}`}>
          <div className={styles.avatar}>
            <span className={styles.avatarInitial}>
              {currentStream.streamerUsername?.[0]?.toUpperCase() || "?"}
            </span>
          </div>
          <span className={styles.name}>{currentStream.streamerUsername}</span>
          <span className={styles.badge}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3a2 2 0 00-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z" />
            </svg>
          </span>
        </div>

        {/* Viewers */}
        {viewers.map((viewer) => (
          <div key={viewer.userId} className={styles.viewer}>
            <div className={styles.avatar}>
              {viewer.avatarUrl ? (
                <img
                  src={viewer.avatarUrl}
                  alt={viewer.username}
                  className={styles.avatarImage}
                />
              ) : (
                <span className={styles.avatarInitial}>
                  {viewer.username?.[0]?.toUpperCase() || "?"}
                </span>
              )}
            </div>
            <span className={styles.name}>{viewer.username}</span>
          </div>
        ))}

        {viewers.length === 0 && (
          <div className={styles.empty}>No viewers yet</div>
        )}
      </div>
    </div>
  );
}
