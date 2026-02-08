// Voice channel component with participant list (F006)

import { useEffect } from "react";
import type { Channel } from "@commune/types";
import { useVoiceStore } from "../../stores/voice";
import { useAuthStore } from "../../stores/auth";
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
  } = useVoiceStore();
  const { user } = useAuthStore();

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
            ⚙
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
              channelId={channel.id}
            />
          ))}
        </div>
      )}
    </div>
  );
}
