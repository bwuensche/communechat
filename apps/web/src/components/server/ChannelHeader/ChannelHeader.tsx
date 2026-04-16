// Channel Header component with pin, soundboard, effects, artifacts, and members buttons (F016, F027, F028, F051, F008)

import { useShallow } from "zustand/react/shallow";
import { usePinStore } from "../../../stores/pins";
import { useMessagesStore } from "../../../stores/messages";
import styles from "./ChannelHeader.module.css";

interface Channel {
  id: string;
  name: string;
  topic?: string | null;
}

interface ChannelHeaderProps {
  channel: Channel;
  serverId?: string;
  onSoundboardToggle?: () => void;
  soundboardOpen?: boolean;
  onEffectsToggle?: () => void;
  effectsOpen?: boolean;
  onArtifactsToggle?: () => void;
  artifactsOpen?: boolean;
  onMembersToggle?: () => void;
  membersOpen?: boolean;
  onlineMemberCount?: number;
}

export function ChannelHeader({
  channel,
  serverId: _serverId,
  onSoundboardToggle,
  soundboardOpen,
  onEffectsToggle,
  effectsOpen,
  onArtifactsToggle,
  artifactsOpen,
  onMembersToggle,
  membersOpen,
  onlineMemberCount,
}: ChannelHeaderProps) {
  const { pinnedMessages } = usePinStore(
    useShallow((s) => ({ pinnedMessages: s.pinnedMessages })),
  );
  const { togglePinnedPanel } = useMessagesStore();

  const pins = pinnedMessages.get(channel.id) || [];
  const pinCount = pins.length;

  return (
    <div className={styles.channelHeader}>
      <div className={styles.channelInfo}>
        <span className={styles.channelHash}>#</span>
        <span className={styles.channelName}>{channel.name}</span>
        {channel.topic && (
          <span className={styles.channelDescription}>{channel.topic}</span>
        )}
      </div>

      <div className={styles.headerActions}>
        {/* Visual Effects Button (F028) */}
        {onEffectsToggle && (
          <button
            className={`${styles.effectsButton} ${effectsOpen ? styles.active : ""}`}
            onClick={onEffectsToggle}
            aria-label="Toggle visual effects"
            aria-pressed={effectsOpen}
            type="button"
            title="Visual Effects"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M7.5 5.6L10 7 8.6 4.5 10 2 7.5 3.4 5 2l1.4 2.5L5 7zm12 9.8L17 14l1.4 2.5L17 19l2.5-1.4L22 19l-1.4-2.5L22 14zM22 2l-2.5 1.4L17 2l1.4 2.5L17 7l2.5-1.4L22 7l-1.4-2.5zm-7.63 5.29a.996.996 0 0 0-1.41 0L1.29 18.96a.996.996 0 0 0 0 1.41l2.34 2.34c.39.39 1.02.39 1.41 0L16.7 11.05a.996.996 0 0 0 0-1.41l-2.33-2.35zm-1.03 5.49l-2.12-2.12 2.44-2.44 2.12 2.12-2.44 2.44z" />
            </svg>
          </button>
        )}

        {/* Soundboard Button (F027) */}
        {onSoundboardToggle && (
          <button
            className={`${styles.soundboardButton} ${soundboardOpen ? styles.active : ""}`}
            onClick={onSoundboardToggle}
            aria-label="Toggle soundboard"
            aria-pressed={soundboardOpen}
            type="button"
            title="Soundboard"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6zm-2 16c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z" />
            </svg>
          </button>
        )}

        {/* Artifacts Button (F051) */}
        {onArtifactsToggle && (
          <button
            className={`${styles.artifactsButton} ${artifactsOpen ? styles.active : ""}`}
            onClick={onArtifactsToggle}
            aria-label="Toggle channel artifacts"
            aria-pressed={artifactsOpen}
            type="button"
            title="Artifacts"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm-1 7V3.5L18.5 9H13zM6 20V4h5v7h7v9H6z" />
              <path d="M8 14h8v2H8zm0-3h5v2H8z" opacity="0.6" />
            </svg>
          </button>
        )}

        {/* Pin Button (F016) */}
        {pinCount > 0 && (
          <button
            className={styles.pinButton}
            onClick={() => togglePinnedPanel(channel.id)}
            aria-label={`View ${pinCount} pinned messages`}
            type="button"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
            </svg>
            <span className={styles.pinCount}>{pinCount}</span>
          </button>
        )}

        {/* Members Button (F008) */}
        {onMembersToggle && (
          <button
            className={`${styles.membersButton} ${membersOpen ? styles.active : ""}`}
            onClick={onMembersToggle}
            aria-label="Toggle members panel"
            aria-pressed={membersOpen}
            type="button"
            title="Members"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
            </svg>
            {typeof onlineMemberCount === "number" && onlineMemberCount > 0 && (
              <span className={styles.memberCount}>{onlineMemberCount}</span>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
