// Voice participant component (F006 + F007)

import { useState, useCallback, useEffect, useRef } from "react";
import type { VoiceParticipant as VoiceParticipantType } from "../../../stores/voice";
import { useVoiceStore } from "../../../stores/voice";
import { useStreamStore } from "../../../stores/stream";
import styles from "./VoiceParticipant.module.css";

interface VoiceParticipantProps {
  participant: VoiceParticipantType;
  isCurrentUser?: boolean;
  channelId?: string;
}

export function VoiceParticipant({
  participant,
  isCurrentUser,
  channelId,
}: VoiceParticipantProps) {
  const { username, userId, muted, deafened, speaking, streaming } =
    participant;
  const [showControls, setShowControls] = useState(false);

  const { getMemberVolume, setMemberVolume, isLocallyMuted, toggleLocalMute } =
    useVoiceStore();

  const { joinStream } = useStreamStore();

  const controlsRef = useRef<HTMLDivElement>(null);

  const volume = getMemberVolume(userId);
  const locallyMuted = isLocallyMuted(userId);

  // Click-outside and escape key to close controls
  useEffect(() => {
    if (!showControls) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        controlsRef.current &&
        !controlsRef.current.contains(e.target as Node)
      ) {
        setShowControls(false);
      }
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowControls(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [showControls]);

  const handleToggleControls = useCallback(() => {
    if (!isCurrentUser) {
      setShowControls((prev) => !prev);
    }
  }, [isCurrentUser]);

  const handleVolumeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setMemberVolume(userId, parseInt(e.target.value, 10));
    },
    [userId, setMemberVolume],
  );

  const handleLocalMuteToggle = useCallback(() => {
    toggleLocalMute(userId);
  }, [userId, toggleLocalMute]);

  const handleWatchStream = useCallback(() => {
    if (channelId && streaming && !isCurrentUser) {
      joinStream(channelId);
    }
  }, [channelId, streaming, isCurrentUser, joinStream]);

  // Debug logging for streaming icon visibility
  useEffect(() => {
    console.log(
      `[VoiceParticipant] Streaming icon ${streaming ? "now visible" : "hidden"} for: ${userId} (${username})`,
    );
  }, [streaming, userId, username]);

  return (
    <div
      className={`${styles.participant} ${speaking ? styles.speaking : ""} ${locallyMuted ? styles.locallyMuted : ""}`}
    >
      <div
        ref={controlsRef}
        className={`${styles.participantInfo} ${!isCurrentUser ? styles.participantInfoClickable : ""}`}
        onClick={handleToggleControls}
      >
        <div className={styles.avatar}>
          <span className={styles.avatarText}>
            {username.charAt(0).toUpperCase()}
          </span>
          {speaking && <div className={styles.speakingRing} />}
        </div>
        <span className={styles.username}>
          {username}
          {isCurrentUser && <span className={styles.youBadge}>(You)</span>}
        </span>
      </div>
      <div className={styles.icons}>
        {/* Screen share indicator (F007) */}
        {streaming && (
          <button
            className={`${styles.streamingIcon} ${!isCurrentUser ? styles.clickable : ""}`}
            onClick={!isCurrentUser ? handleWatchStream : undefined}
            disabled={isCurrentUser}
            title={
              isCurrentUser ? "You are streaming" : "Click to watch stream"
            }
            type="button"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20 18c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2H0v2h24v-2h-4zM4 6h16v10H4V6z" />
            </svg>
          </button>
        )}
        {muted && (
          <span className={styles.icon} title="Muted">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
            </svg>
          </span>
        )}
        {deafened && (
          <span className={styles.icon} title="Deafened">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M4.34 2.93L2.93 4.34 7.29 8.7 7 9H3v6h4l5 5v-6.59l4.18 4.18c-.65.49-1.38.88-2.18 1.11v2.06a8.94 8.94 0 003.61-1.74l2.05 2.05 1.41-1.41L4.34 2.93zM12 4L9.91 6.09 12 8.18V4zm9-2v20l-5-5H6l1.41-1.41L21 2z" />
            </svg>
          </span>
        )}
        {/* Local mute indicator */}
        {locallyMuted && (
          <span className={styles.localMuteIcon} title="Muted for you">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M3.63 3.63a.996.996 0 000 1.41L7.29 8.7 7 9H3v6h4l5 5v-6.59l4.18 4.18c-.65.49-1.38.88-2.18 1.11v2.06c1.38-.31 2.63-.95 3.69-1.81l2.04 2.05c.39.39 1.02.39 1.41 0 .39-.39.39-1.02 0-1.41L5.05 3.63a.996.996 0 00-1.42 0zM12 4L9.91 6.09 12 8.18V4zm7 8c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0021 12c0-4.28-3-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zm-3.5 0c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63z" />
            </svg>
          </span>
        )}
      </div>

      {/* Volume controls (show on hover for remote participants) */}
      {!isCurrentUser && showControls && (
        <div className={styles.controls}>
          <button
            className={`${styles.muteButton} ${locallyMuted ? styles.muteButtonActive : ""}`}
            onClick={handleLocalMuteToggle}
            title={locallyMuted ? "Unmute for me" : "Mute for me"}
          >
            {locallyMuted ? (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M3.63 3.63a.996.996 0 000 1.41L7.29 8.7 7 9H3v6h4l5 5v-6.59l4.18 4.18c-.65.49-1.38.88-2.18 1.11v2.06c1.38-.31 2.63-.95 3.69-1.81l2.04 2.05c.39.39 1.02.39 1.41 0 .39-.39.39-1.02 0-1.41L5.05 3.63a.996.996 0 00-1.42 0zM12 4L9.91 6.09 12 8.18V4zm7 8c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.796 8.796 0 0021 12c0-4.28-3-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zm-3.5 0c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63z" />
              </svg>
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
              </svg>
            )}
          </button>
          <input
            type="range"
            className={styles.volumeSlider}
            min="0"
            max="100"
            value={locallyMuted ? 0 : volume}
            onChange={handleVolumeChange}
            disabled={locallyMuted}
            title={`Volume: ${locallyMuted ? 0 : volume}%`}
          />
        </div>
      )}
    </div>
  );
}
