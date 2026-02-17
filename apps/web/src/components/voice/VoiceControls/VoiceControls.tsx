// Voice controls component (F006 + F007 + F014)

import { useState } from "react";
import { useVoiceStore } from "../../../stores/voice";
import { useStreamStore } from "../../../stores/stream";
import { useAuthStore } from "../../../stores/auth";
import { GoLiveModal } from "../GoLiveModal";
import { ScreenShareModal } from "../ScreenShareModal";
import styles from "./VoiceControls.module.css";

export function VoiceControls() {
  const {
    connected,
    currentChannelId,
    localMuted,
    localDeafened,
    isScreenSharing,
    currentScreenSharer,
    toggleMute,
    toggleDeafen,
    leaveChannel,
    stopScreenShare,
  } = useVoiceStore();

  const { isStreaming, currentStream, endStream } = useStreamStore();
  const { user } = useAuthStore();
  const [showGoLiveModal, setShowGoLiveModal] = useState(false);
  const [showScreenShareModal, setShowScreenShareModal] = useState(false);

  if (!connected || !currentChannelId) {
    return null;
  }

  // Someone else is sharing (not us)
  const someoneElseSharing =
    currentScreenSharer && currentScreenSharer !== user?.id;

  // Someone else is streaming (not us)
  const someoneElseStreaming =
    currentStream && currentStream.streamerId !== user?.id;

  // Can't use screen share and Go Live at the same time
  const canGoLive =
    !isScreenSharing && !someoneElseStreaming && !someoneElseSharing;

  const handleScreenShareToggle = () => {
    if (isScreenSharing) {
      stopScreenShare();
    } else {
      setShowScreenShareModal(true);
    }
  };

  const handleGoLiveClick = () => {
    if (isStreaming) {
      endStream();
    } else {
      setShowGoLiveModal(true);
    }
  };

  return (
    <div className={styles.controls}>
      <button
        className={`${styles.button} ${localMuted ? styles.active : ""}`}
        onClick={toggleMute}
        title={localMuted ? "Unmute" : "Mute"}
      >
        {localMuted ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
          </svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
            <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
          </svg>
        )}
      </button>

      <button
        className={`${styles.button} ${localDeafened ? styles.active : ""}`}
        onClick={toggleDeafen}
        title={localDeafened ? "Undeafen" : "Deafen"}
      >
        {localDeafened ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M4.34 2.93L2.93 4.34 7.29 8.7 7 9H3v6h4l5 5v-6.59l4.18 4.18c-.65.49-1.38.88-2.18 1.11v2.06a8.94 8.94 0 003.61-1.74l2.05 2.05 1.41-1.41L4.34 2.93zM12 4L9.91 6.09 12 8.18V4zm9-2v20l-5-5H6l1.41-1.41L21 2z" />
          </svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 1c-4.97 0-9 4.03-9 9v7c0 1.66 1.34 3 3 3h3v-8H5v-2c0-3.87 3.13-7 7-7s7 3.13 7 7v2h-4v8h3c1.66 0 3-1.34 3-3v-7c0-4.97-4.03-9-9-9z" />
          </svg>
        )}
      </button>

      {/* Screen share button (F007) */}
      <button
        className={`${styles.button} ${isScreenSharing ? styles.screenActive : ""} ${someoneElseSharing ? styles.disabled : ""}`}
        onClick={handleScreenShareToggle}
        disabled={!!someoneElseSharing || isStreaming}
        title={
          isScreenSharing
            ? "Stop sharing"
            : someoneElseSharing
              ? "Someone else is sharing"
              : isStreaming
                ? "Cannot share while streaming"
                : "Share your screen"
        }
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d="M20 18c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z" />
        </svg>
      </button>

      {/* Go Live button (F014) */}
      <button
        className={`${styles.button} ${isStreaming ? styles.goLiveActive : styles.goLive} ${!canGoLive && !isStreaming ? styles.disabled : ""}`}
        onClick={handleGoLiveClick}
        disabled={!canGoLive && !isStreaming}
        title={
          isStreaming
            ? "Stop streaming"
            : someoneElseStreaming
              ? "Someone else is streaming"
              : isScreenSharing
                ? "Cannot stream while screen sharing"
                : "Go Live"
        }
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d="M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3a2 2 0 00-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z" />
        </svg>
      </button>

      <button
        className={`${styles.button} ${styles.disconnect}`}
        onClick={leaveChannel}
        title="Disconnect"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08c-.18-.17-.29-.42-.29-.7 0-.28.11-.53.29-.71C3.34 8.78 7.46 7 12 7s8.66 1.78 11.71 4.67c.18.18.29.43.29.71 0 .28-.11.53-.29.71l-2.48 2.48c-.18.18-.43.29-.71.29-.27 0-.52-.11-.7-.28-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
        </svg>
      </button>

      {/* Go Live Modal (F014) */}
      {showGoLiveModal && (
        <GoLiveModal
          channelId={currentChannelId}
          onClose={() => setShowGoLiveModal(false)}
        />
      )}

      {/* Screen Share Modal (F007) */}
      {showScreenShareModal && (
        <ScreenShareModal onClose={() => setShowScreenShareModal(false)} />
      )}
    </div>
  );
}
