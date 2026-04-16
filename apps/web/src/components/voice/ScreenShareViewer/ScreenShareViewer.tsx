// Screen share viewer component (F007)

import { useRef, useEffect, useState, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useVoiceStore } from "../../../stores/voice";
import { livekitService } from "../../../services/livekit";
import styles from "./ScreenShareViewer.module.css";

interface ScreenShareViewerProps {
  onClose?: () => void;
}

export function ScreenShareViewer({ onClose }: ScreenShareViewerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isStreamReady, setIsStreamReady] = useState(false);
  const { currentScreenSharer, getChannelParticipants, currentChannelId } =
    useVoiceStore(
      useShallow((s) => ({
        currentScreenSharer: s.currentScreenSharer,
        getChannelParticipants: s.getChannelParticipants,
        currentChannelId: s.currentChannelId,
      })),
    );

  // Get screen sharer's info
  const participants = currentChannelId
    ? getChannelParticipants(currentChannelId)
    : [];
  const sharer = participants.find((p) => p.userId === currentScreenSharer);

  // Handle fullscreen toggle on click
  const handleFullscreen = useCallback(() => {
    videoRef.current?.requestFullscreen?.();
  }, []);

  // Reset stream ready state when sharer changes
  useEffect(() => {
    setIsStreamReady(false);
  }, [currentScreenSharer]);

  // Connect to LiveKit screen share track
  useEffect(() => {
    if (currentScreenSharer && videoRef.current) {
      console.log(
        `[ScreenShareViewer] Mounting viewer for ${currentScreenSharer}, attempting to attach track`,
      );

      try {
        livekitService.attachScreenShareTrack(
          videoRef.current,
          currentScreenSharer,
        );
        console.log(
          `[ScreenShareViewer] Successfully attached screen share track from ${currentScreenSharer}`,
        );
      } catch (error) {
        console.error(
          `[ScreenShareViewer] Failed to attach screen share track from ${currentScreenSharer}:`,
          error,
        );
      }

      return () => {
        console.log(
          `[ScreenShareViewer] Unmounting viewer for ${currentScreenSharer}, detaching track`,
        );
        if (videoRef.current) {
          try {
            livekitService.detachScreenShareTrack(videoRef.current);
          } catch (error) {
            console.error(
              `[ScreenShareViewer] Failed to detach screen share track:`,
              error,
            );
          }
        }
      };
    }
  }, [currentScreenSharer]);

  if (!currentScreenSharer || !sharer) {
    return null;
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.sharerName}>{sharer.username}'s screen</span>
        {onClose && (
          <button
            className={styles.closeButton}
            onClick={onClose}
            title="Close"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        )}
      </div>
      <div className={styles.videoContainer}>
        <video
          ref={videoRef}
          className={styles.video}
          autoPlay
          playsInline
          muted
          onClick={handleFullscreen}
          onPlaying={() => setIsStreamReady(true)}
          title="Click for fullscreen"
        />
        {/* Placeholder when no stream connected */}
        {!isStreamReady && (
          <div className={styles.placeholder}>
            <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20 18c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z" />
            </svg>
            <span>Waiting for stream...</span>
          </div>
        )}
      </div>
    </div>
  );
}
