// Screen share viewer component (F007)

import { useRef } from 'react';
import { useVoiceStore } from '../../stores/voice';
import styles from './ScreenShareViewer.module.css';

interface ScreenShareViewerProps {
  onClose?: () => void;
}

export function ScreenShareViewer({ onClose }: ScreenShareViewerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { currentScreenSharer, getChannelParticipants, currentChannelId } = useVoiceStore();

  // Get screen sharer's info
  const participants = currentChannelId ? getChannelParticipants(currentChannelId) : [];
  const sharer = participants.find((p) => p.userId === currentScreenSharer);

  if (!currentScreenSharer || !sharer) {
    return null;
  }

  // TODO: Connect to LiveKit screen share track
  // useEffect(() => {
  //   if (room && currentScreenSharer) {
  //     const participant = room.participants.get(currentScreenSharer);
  //     const track = participant?.getTrack(Track.Source.ScreenShare);
  //     if (track && videoRef.current) {
  //       track.attach(videoRef.current);
  //     }
  //     return () => {
  //       if (track && videoRef.current) {
  //         track.detach(videoRef.current);
  //       }
  //     };
  //   }
  // }, [currentScreenSharer, room]);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.sharerName}>{sharer.username}'s screen</span>
        {onClose && (
          <button className={styles.closeButton} onClick={onClose} title="Close">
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
        />
        {/* Placeholder when no stream connected */}
        <div className={styles.placeholder}>
          <svg width="48" height="48" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20 18c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z" />
          </svg>
          <span>Waiting for stream...</span>
        </div>
      </div>
    </div>
  );
}
