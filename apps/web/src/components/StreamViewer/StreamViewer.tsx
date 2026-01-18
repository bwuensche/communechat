// Stream viewer component - theater mode (F014)

import { useState, useEffect } from 'react';
import { useStreamStore } from '../../stores/stream';
import { useAuthStore } from '../../stores/auth';
import { StreamChat } from '../StreamChat';
import { ViewerList } from '../ViewerList';
import styles from './StreamViewer.module.css';

// Format duration in seconds to HH:MM:SS or MM:SS
function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return hours > 0
    ? `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
    : `${minutes}:${secs.toString().padStart(2, '0')}`;
}

export function StreamViewer() {
  const { currentStream, isStreaming, isViewing, leaveStream, endStream } = useStreamStore();
  const { user } = useAuthStore();
  const [duration, setDuration] = useState(0);

  // Update duration every second
  useEffect(() => {
    if (!currentStream) return;

    const startTime = new Date(currentStream.startedAt).getTime();

    // Calculate initial duration
    const updateDuration = () => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      setDuration(elapsed);
    };

    updateDuration();
    const interval = setInterval(updateDuration, 1000);

    return () => clearInterval(interval);
  }, [currentStream?.startedAt]);

  if (!currentStream || (!isStreaming && !isViewing)) {
    return null;
  }

  const isOwnStream = currentStream.streamerId === user?.id;
  const durationStr = formatDuration(duration);

  const handleClose = () => {
    if (isOwnStream) {
      endStream();
    } else {
      leaveStream();
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.streamArea}>
        {/* Header bar */}
        <div className={styles.header}>
          <div className={styles.streamInfo}>
            <div className={styles.liveIndicator}>
              <span className={styles.liveDot} />
              LIVE
            </div>
            <span className={styles.streamerName}>{currentStream.streamerUsername}</span>
            {currentStream.title && (
              <span className={styles.title}>{currentStream.title}</span>
            )}
          </div>
          <div className={styles.streamMeta}>
            <span className={styles.viewerCount}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z" />
              </svg>
              {currentStream.viewerCount}
            </span>
            <span className={styles.duration}>{durationStr}</span>
            <span className={styles.quality}>{currentStream.quality}</span>
          </div>
          <button className={styles.closeButton} onClick={handleClose}>
            {isOwnStream ? 'End Stream' : 'Leave'}
          </button>
        </div>

        {/* Video placeholder - actual video would come from LiveKit */}
        <div className={styles.videoArea}>
          <div className={styles.videoPlaceholder}>
            <svg width="64" height="64" viewBox="0 0 24 24" fill="currentColor">
              <path d="M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3a2 2 0 00-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z" />
            </svg>
            <p>Stream video will appear here</p>
          </div>
        </div>
      </div>

      {/* Sidebar with viewer list and chat */}
      <div className={styles.sidebar}>
        <ViewerList />
        <StreamChat />
      </div>
    </div>
  );
}
