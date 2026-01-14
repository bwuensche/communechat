// TypingIndicator component (F004c)

import { useMessagesStore } from '../../stores/messages';
import styles from './TypingIndicator.module.css';

interface TypingIndicatorProps {
  channelId: string;
  currentUserId: string;
}

export function TypingIndicator({
  channelId,
  currentUserId,
}: TypingIndicatorProps) {
  const { typingUsers } = useMessagesStore();

  // Get typing users for this channel, excluding current user
  const users = (typingUsers.get(channelId) || []).filter(
    (user) => user.id !== currentUserId
  );

  if (users.length === 0) {
    return null;
  }

  const text = formatTypingText(users.map((u) => u.username));

  return (
    <div
      className={styles.container}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className={styles.dots} aria-hidden="true">
        <span className={styles.dot} />
        <span className={styles.dot} />
        <span className={styles.dot} />
      </div>
      <span className={styles.text}>{text}</span>
    </div>
  );
}

function formatTypingText(usernames: string[]): string {
  if (usernames.length === 0) {
    return '';
  }
  if (usernames.length === 1) {
    return `${usernames[0]} is typing...`;
  }
  if (usernames.length === 2) {
    return `${usernames[0]} and ${usernames[1]} are typing...`;
  }
  if (usernames.length === 3) {
    return `${usernames[0]}, ${usernames[1]}, and ${usernames[2]} are typing...`;
  }
  return 'Several people are typing...';
}
