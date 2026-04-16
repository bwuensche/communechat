import { useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useDMStore } from "../../../stores/dms";
import { DMHeader } from "../DMHeader";
import { DMMessageList } from "../DMMessageList";
import { DMComposer } from "../DMComposer";
import { TypingIndicator } from "../../chat/TypingIndicator";
import styles from "./DMView.module.css";

interface DMViewProps {
  currentUserId: string;
}

export function DMView({ currentUserId }: DMViewProps) {
  const {
    currentConversationId,
    currentConversation,
    typingUsers,
    closeConversation,
  } = useDMStore(
    useShallow((s) => ({
      currentConversationId: s.currentConversationId,
      currentConversation: s.currentConversation,
      typingUsers: s.typingUsers,
      closeConversation: s.closeConversation,
    })),
  );

  const conversationTypingUsers = useMemo(() => {
    if (!currentConversationId) return [];
    return typingUsers.get(currentConversationId) || [];
  }, [currentConversationId, typingUsers]);

  // Filter out current user from typing users
  const displayTypingUsers = useMemo(() => {
    return conversationTypingUsers.filter((u) => u.userId !== currentUserId);
  }, [conversationTypingUsers, currentUserId]);

  if (!currentConversationId || !currentConversation) {
    return (
      <div className={styles.container}>
        <div className={styles.placeholder}>
          <div className={styles.placeholderIcon}>
            <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
              <path
                d="M16 20C16 16.6863 18.6863 14 22 14H42C45.3137 14 48 16.6863 48 20V40C48 43.3137 45.3137 46 42 46H34L24 56V46H22C18.6863 46 16 43.3137 16 40V20Z"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="26" cy="30" r="2" fill="currentColor" />
              <circle cx="32" cy="30" r="2" fill="currentColor" />
              <circle cx="38" cy="30" r="2" fill="currentColor" />
            </svg>
          </div>
          <h2 className={styles.placeholderTitle}>Select a conversation</h2>
          <p className={styles.placeholderText}>
            Choose from your existing conversations or start a new one
          </p>
        </div>
      </div>
    );
  }

  const placeholder = currentConversation.isGroup
    ? "Message the group..."
    : `Message @${
        currentConversation.participants.find((p) => p.userId !== currentUserId)
          ?.user.username || "user"
      }`;

  return (
    <div className={styles.container}>
      <DMHeader
        conversation={currentConversation}
        currentUserId={currentUserId}
        onClose={closeConversation}
      />

      <DMMessageList
        conversationId={currentConversationId}
        currentUserId={currentUserId}
      />

      {displayTypingUsers.length > 0 && (
        <div className={styles.typingIndicator}>
          <TypingIndicator users={displayTypingUsers} />
        </div>
      )}

      <DMComposer
        conversationId={currentConversationId}
        placeholder={placeholder}
      />
    </div>
  );
}
