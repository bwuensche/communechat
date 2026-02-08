// TypingIndicator component (F004c)

import { useMessagesStore } from "../../stores/messages";
import type { AgentStatusEntry } from "../../stores/messages";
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

// Map color names to CSS custom property values
const COLOR_MAP: Record<string, string> = {
  primary: "var(--color-primary-400)",
  success: "var(--color-success-400)",
  warning: "var(--color-warning-400)",
  info: "var(--color-info-400)",
  error: "var(--color-error-400)",
};

export function TypingIndicator(props: TypingIndicatorProps) {
  const { typingUsers, messages, agentStatuses } = useMessagesStore();

  let users: Array<{ username: string }>;
  let activeAgentStatuses: AgentStatusEntry[] = [];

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

    // Get active agent statuses for this channel
    const channelAgentStatuses = agentStatuses.get(props.channelId);
    if (channelAgentStatuses) {
      activeAgentStatuses = Array.from(channelAgentStatuses.values()).filter(
        (s) => s.text !== "",
      );
    }

    // Collect agent user IDs with active status (exclude from typing)
    const agentStatusUserIds = new Set(
      activeAgentStatuses.map((s) => s.userId),
    );

    // Fetch from store by channelId, filtering out current user, users
    // who have an active streaming message, and agents with active status
    users = (typingUsers.get(props.channelId) || [])
      .filter(
        (user) =>
          user.id !== props.currentUserId &&
          !streamingUserIds.has(user.id) &&
          !agentStatusUserIds.has(user.id),
      )
      .map((u) => ({ username: u.username }));
  } else {
    users = [];
  }

  const isTyping = users.length > 0;
  const hasAgentStatuses = activeAgentStatuses.length > 0;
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
      {/* Agent status updates */}
      {hasAgentStatuses &&
        activeAgentStatuses.map((status) => (
          <div key={status.userId} className={styles.agentStatus}>
            <span
              className={styles.agentStatusDot}
              style={{
                backgroundColor: COLOR_MAP[status.color] || COLOR_MAP.primary,
              }}
            />
            <span className={styles.agentStatusText}>
              <strong>{status.username}</strong> {status.text}
            </span>
          </div>
        ))}
      {/* Regular typing indicator */}
      {isTyping && (
        <div className={styles.typingRow}>
          <div className={styles.dots} aria-hidden="true">
            <span className={styles.dot} />
            <span className={styles.dot} />
            <span className={styles.dot} />
          </div>
          <span className={styles.text}>{text}</span>
        </div>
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
