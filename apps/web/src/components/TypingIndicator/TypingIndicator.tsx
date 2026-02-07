// TypingIndicator component (F004c)

import { useMessagesStore } from "../../stores/messages";
import styles from "./TypingIndicator.module.css";

// User type for direct users prop
interface TypingUser {
  userId?: string;
  id?: string;
  username?: string;
  displayName?: string;
}

// Channel-based props (fetches from store)
interface ChannelTypingIndicatorProps {
  channelId: string;
  currentUserId: string;
  users?: never;
}

// User-array-based props (direct users)
interface UsersTypingIndicatorProps {
  users: TypingUser[];
  channelId?: never;
  currentUserId?: never;
}

export type TypingIndicatorProps =
  | ChannelTypingIndicatorProps
  | UsersTypingIndicatorProps;

export function TypingIndicator(props: TypingIndicatorProps) {
  const { typingUsers, messages } = useMessagesStore();

  let users: Array<{ username: string }>;

  if ("users" in props && props.users) {
    // Direct users array provided
    users = props.users.map((u) => ({
      username: u.username || u.displayName || "User",
    }));
  } else if ("channelId" in props && props.channelId) {
    // Collect IDs of users who currently have a streaming message in this channel
    const channelMessages = messages.get(props.channelId) || [];
    const streamingUserIds = new Set(
      channelMessages
        .filter((m) => m.streaming)
        .map((m) => m.author?.id)
        .filter(Boolean),
    );

    // Fetch from store by channelId, filtering out current user and users
    // who have an active streaming message (typing indicator is redundant)
    users = (typingUsers.get(props.channelId) || [])
      .filter(
        (user) =>
          user.id !== props.currentUserId && !streamingUserIds.has(user.id),
      )
      .map((u) => ({ username: u.username }));
  } else {
    users = [];
  }

  const isTyping = users.length > 0;
  const text = isTyping ? formatTypingText(users.map((u) => u.username)) : "";

  // Always render container to reserve layout space and prevent
  // the message list from shifting when typing indicator appears/disappears
  return (
    <div
      className={styles.container}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {isTyping && (
        <>
          <div className={styles.dots} aria-hidden="true">
            <span className={styles.dot} />
            <span className={styles.dot} />
            <span className={styles.dot} />
          </div>
          <span className={styles.text}>{text}</span>
        </>
      )}
    </div>
  );
}

function formatTypingText(usernames: string[]): string {
  if (usernames.length === 0) {
    return "";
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
  return "Several people are typing...";
}
