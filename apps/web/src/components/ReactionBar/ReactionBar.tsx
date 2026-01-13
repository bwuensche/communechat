// Reaction bar component (F012)
// Displays emoji reactions below messages

import { useState, useCallback } from 'react';
import type { ReactionSummary } from '../../stores/messages';
import { EmojiPicker } from '../EmojiPicker/EmojiPicker';
import styles from './ReactionBar.module.css';

interface ReactionBarProps {
  messageId: string;
  channelId: string;
  reactions: ReactionSummary[];
  onAddReaction: (messageId: string, channelId: string, emoji: string) => void;
  onRemoveReaction: (messageId: string, channelId: string, emoji: string) => void;
}

export function ReactionBar({
  messageId,
  channelId,
  reactions,
  onAddReaction,
  onRemoveReaction,
}: ReactionBarProps) {
  const [showPicker, setShowPicker] = useState(false);

  const handleReactionClick = useCallback(
    (emoji: string, hasReacted: boolean) => {
      if (hasReacted) {
        onRemoveReaction(messageId, channelId, emoji);
      } else {
        onAddReaction(messageId, channelId, emoji);
      }
    },
    [messageId, channelId, onAddReaction, onRemoveReaction]
  );

  const handleEmojiSelect = useCallback(
    (emoji: string) => {
      onAddReaction(messageId, channelId, emoji);
      setShowPicker(false);
    },
    [messageId, channelId, onAddReaction]
  );

  const handleAddClick = useCallback(() => {
    setShowPicker((prev) => !prev);
  }, []);

  const handleClosePicker = useCallback(() => {
    setShowPicker(false);
  }, []);

  // Generate tooltip text for reactions
  const getReactionTooltip = (reaction: ReactionSummary): string => {
    const count = reaction.count;
    if (count === 1) {
      return reaction.hasReacted ? 'You reacted' : '1 reaction';
    }
    if (reaction.hasReacted) {
      return `You and ${count - 1} other${count > 2 ? 's' : ''} reacted`;
    }
    return `${count} reactions`;
  };

  return (
    <div className={styles.reactionBar}>
      {reactions.map((reaction) => (
        <button
          key={reaction.emoji}
          type="button"
          className={`${styles.reactionBadge} ${reaction.hasReacted ? styles.active : ''}`}
          onClick={() => handleReactionClick(reaction.emoji, reaction.hasReacted)}
          title={getReactionTooltip(reaction)}
        >
          <span className={styles.emoji}>{reaction.emoji}</span>
          <span className={styles.count}>{reaction.count}</span>
        </button>
      ))}

      <div className={styles.addContainer}>
        <button
          type="button"
          className={styles.addButton}
          onClick={handleAddClick}
          title="Add reaction"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="16" />
            <line x1="8" y1="12" x2="16" y2="12" />
          </svg>
        </button>

        {showPicker && (
          <EmojiPicker onSelect={handleEmojiSelect} onClose={handleClosePicker} />
        )}
      </div>
    </div>
  );
}
