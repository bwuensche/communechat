// Channel Header component with pin button (F016)

import { useMessagesStore } from '../../stores/messages';
import styles from './ChannelHeader.module.css';

interface Channel {
  id: string;
  name: string;
  topic?: string | null;
}

interface ChannelHeaderProps {
  channel: Channel;
}

export function ChannelHeader({ channel }: ChannelHeaderProps) {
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
  );
}
