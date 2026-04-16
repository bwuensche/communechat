// Voice channel component with participant list (F006)

import { useEffect } from "react";
import type { Channel } from "@commune/types";
import { useShallow } from "zustand/react/shallow";
import { useVoiceStore } from "../../../stores/voice";
import { useAuthStore } from "../../../stores/auth";
import { VoiceParticipant } from "../VoiceParticipant";
import styles from "./VoiceChannel.module.css";

interface VoiceChannelProps {
  channel: Channel;
  isActive: boolean;
  onSelect: () => void;
  onEdit?: () => void;
  canManage?: boolean;
}

export function VoiceChannel({
  channel,
  isActive,
  onSelect,
  onEdit,
  canManage,
}: VoiceChannelProps) {
  const {
    currentChannelId,
    connecting,
    joinChannel,
    getChannelParticipants,
    fetchChannelState,
  } = useVoiceStore(
    useShallow((s) => ({
      currentChannelId: s.currentChannelId,
      connecting: s.connecting,
      joinChannel: s.joinChannel,
      getChannelParticipants: s.getChannelParticipants,
      fetchChannelState: s.fetchChannelState,
    })),
  );
  const { user } = useAuthStore(useShallow((s) => ({ user: s.user })));

  useEffect(() => {
    fetchChannelState(channel.id);
  }, [channel.id, fetchChannelState]);

  const participants = getChannelParticipants(channel.id);
  const isConnected = currentChannelId === channel.id;
  const isConnecting = connecting && !isConnected;

  const handleJoin = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isConnected) {
      joinChannel(channel.id);
    }
  };

  return (
    <div className={styles.container}>
      <div
        role="button"
        tabIndex={0}
        className={`${styles.channel} ${isActive ? styles.active : ""} ${isConnected ? styles.connected : ""}`}
        onClick={onSelect}
        onDoubleClick={handleJoin}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
        onContextMenu={(e) => {
          if (canManage && onEdit) {
            e.preventDefault();
            onEdit();
          }
        }}
      >
        <span className={styles.channelIcon}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
            <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
          </svg>
        </span>
        <span className={styles.channelName}>{channel.name}</span>
        {!isConnected && (
          <button
            className={styles.joinButton}
            onClick={handleJoin}
            disabled={isConnecting}
            title="Join voice channel"
          >
            {isConnecting ? (
              <span className={styles.spinner} />
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>
        )}
        {canManage && onEdit && (
          <button
            className={styles.editButton}
            onClick={(e) => {
              e.stopPropagation();
              onEdit();
            }}
            title="Edit channel"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84a.48.48 0 0 0-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96a.49.49 0 0 0-.59.22L2.74 8.87a.48.48 0 0 0 .12.61l2.03 1.58c-.05.3-.07.62-.07.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z" />
            </svg>
          </button>
        )}
      </div>

      {/* Participant list */}
      {participants.length > 0 && (
        <div className={styles.participantList}>
          {participants.map((participant) => (
            <VoiceParticipant
              key={participant.userId}
              participant={participant}
              isCurrentUser={participant.userId === user?.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
