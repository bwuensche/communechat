// Channel Header component with pin and soundboard buttons (F016, F027)

import { useMessagesStore } from '../../stores/messages';
import styles from './ChannelHeader.module.css';

interface Channel {
  id: string;
  name: string;
  topic?: string | null;
}

interface ChannelHeaderProps {
  channel: Channel;
  onSoundboardToggle?: () => void;
  soundboardOpen?: boolean;
}

export function ChannelHeader({ channel, onSoundboardToggle, soundboardOpen }: ChannelHeaderProps) {
  const { pinnedMessages, togglePinnedPanel } = useMessagesStore();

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
        {/* Soundboard Button (F027) */}
        {onSoundboardToggle && (
          <button
            className={`${styles.soundboardButton} ${soundboardOpen ? styles.active : ''}`}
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

        {/* Pin Button (F016) */}
        {pinCount > 0 && (
          <button
            className={styles.pinButton}
            onClick={() => togglePinnedPanel(channel.id)}
            aria-label={`View ${pinCount} pinned messages`}
            type="button"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M16 12V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z"/>
            </svg>
            <span className={styles.pinCount}>{pinCount}</span>
          </button>
        )}
      </div>
    </div>
  );
}
