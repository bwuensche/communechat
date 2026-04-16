// Voice status bar component (F006)
// Shows current voice connection status at bottom of sidebar

import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useVoiceStore } from "../../../stores/voice";
import { useChannelStore } from "../../../stores/channels";
import { VoiceControls } from "../VoiceControls";
import styles from "./VoiceStatusBar.module.css";

export function VoiceStatusBar() {
  const { connected, connecting, currentChannelId, error, clearError } =
    useVoiceStore(
      useShallow((s) => ({
        connected: s.connected,
        connecting: s.connecting,
        currentChannelId: s.currentChannelId,
        error: s.error,
        clearError: s.clearError,
      })),
    );
  const { categories, uncategorized } = useChannelStore(
    useShallow((s) => ({
      categories: s.categories,
      uncategorized: s.uncategorized,
    })),
  );

  // Find the current channel name in categories or uncategorized
  const currentChannel = useMemo(() => {
    if (!currentChannelId) return null;

    // Search in uncategorized
    const uncatChannel = uncategorized.find((c) => c.id === currentChannelId);
    if (uncatChannel) return uncatChannel;

    // Search in categories
    for (const category of categories) {
      const channel = category.channels.find((c) => c.id === currentChannelId);
      if (channel) return channel;
    }
    return null;
  }, [currentChannelId, categories, uncategorized]);

  if (!connected && !connecting && !error) {
    return null;
  }

  return (
    <div className={styles.container}>
      {error && (
        <div className={styles.error}>
          <span className={styles.errorMessage}>{error}</span>
          <button className={styles.dismissButton} onClick={clearError}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </div>
      )}

      {connecting && (
        <div className={styles.connecting}>
          <span className={styles.spinner} />
          <span>Connecting...</span>
        </div>
      )}

      {connected && currentChannel && (
        <div className={styles.connected}>
          <div className={styles.info}>
            <div className={styles.status}>
              <span className={styles.connectedIcon}>
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                >
                  <circle cx="12" cy="12" r="8" />
                </svg>
              </span>
              <span className={styles.statusText}>Voice Connected</span>
            </div>
            <div className={styles.channelName}>{currentChannel.name}</div>
          </div>
          <VoiceControls />
        </div>
      )}
    </div>
  );
}
