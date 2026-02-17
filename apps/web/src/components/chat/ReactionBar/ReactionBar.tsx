// Reaction bar component (F012)
// Displays emoji reactions below messages with delightful animations

import { useState, useCallback, useEffect, useRef } from "react";
import type { ReactionSummary } from "../../../stores/messages";
import { ReactionTooltip } from "../ReactionTooltip";
import styles from "./ReactionBar.module.css";

interface ReactionBarProps {
  messageId: string;
  channelId: string;
  reactions: ReactionSummary[];
  /** Optional: User data for tooltip display */
  reactionUsers?: Record<
    string,
    { id: string; username: string; avatarUrl?: string }[]
  >;
  onAddReaction: (messageId: string, channelId: string, emoji: string) => void;
  onRemoveReaction: (
    messageId: string,
    channelId: string,
    emoji: string,
  ) => void;
}

// Counter component with flip animation on change
function AnimatedCount({ count }: { count: number }) {
  const [displayCount, setDisplayCount] = useState(count);
  const [isAnimating, setIsAnimating] = useState(false);
  const prevCountRef = useRef(count);

  useEffect(() => {
    if (prevCountRef.current !== count) {
      setIsAnimating(true);
      // Update display count midway through animation
      const timer = setTimeout(() => {
        setDisplayCount(count);
      }, 80);
      // Reset animation state
      const animTimer = setTimeout(() => {
        setIsAnimating(false);
      }, 200);
      prevCountRef.current = count;
      return () => {
        clearTimeout(timer);
        clearTimeout(animTimer);
      };
    }
  }, [count]);

  return (
    <span className={styles.count}>
      <span
        className={`${styles.countInner} ${isAnimating ? styles.counting : ""}`}
      >
        {displayCount}
      </span>
    </span>
  );
}

export function ReactionBar({
  messageId,
  channelId,
  reactions,
  reactionUsers,
  onAddReaction,
  onRemoveReaction,
}: ReactionBarProps) {
  const [freshReactions, setFreshReactions] = useState<Set<string>>(new Set());
  const [hoveredReaction, setHoveredReaction] = useState<string | null>(null);
  const hoverTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const prevReactionsRef = useRef<string[]>([]);

  // Track fresh (newly added) reactions for pulse animation
  useEffect(() => {
    const currentEmojis = reactions.map((r) => r.emoji);
    const prevEmojis = prevReactionsRef.current;

    // Find newly added reactions
    const newEmojis = currentEmojis.filter((e) => !prevEmojis.includes(e));
    if (newEmojis.length > 0) {
      setFreshReactions(new Set(newEmojis));
      // Clear fresh state after animation completes
      const timer = setTimeout(() => {
        setFreshReactions(new Set());
      }, 800);
      return () => clearTimeout(timer);
    }

    prevReactionsRef.current = currentEmojis;
  }, [reactions]);

  const handleReactionClick = useCallback(
    (emoji: string, hasReacted: boolean) => {
      if (hasReacted) {
        onRemoveReaction(messageId, channelId, emoji);
      } else {
        onAddReaction(messageId, channelId, emoji);
      }
    },
    [messageId, channelId, onAddReaction, onRemoveReaction],
  );

  // Build class names for reaction badge
  const getReactionClasses = (reaction: ReactionSummary): string => {
    const classes = [styles.reactionBadge];
    if (reaction.hasReacted) classes.push(styles.active);
    if (freshReactions.has(reaction.emoji)) classes.push(styles.fresh);
    return classes.join(" ");
  };

  // Handle hover with delay for tooltip
  const handleReactionMouseEnter = useCallback((emoji: string) => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
    }
    hoverTimeoutRef.current = setTimeout(() => {
      setHoveredReaction(emoji);
    }, 300); // 300ms delay before showing tooltip
  }, []);

  const handleReactionMouseLeave = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    setHoveredReaction(null);
  }, []);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
      }
    };
  }, []);

  // Don't render if there are no reactions
  if (reactions.length === 0) {
    return null;
  }

  return (
    <div className={styles.reactionBar}>
      {reactions.map((reaction) => (
        <div
          key={reaction.emoji}
          className={styles.reactionWrapper}
          onMouseEnter={() => handleReactionMouseEnter(reaction.emoji)}
          onMouseLeave={handleReactionMouseLeave}
        >
          <button
            type="button"
            className={getReactionClasses(reaction)}
            onClick={() =>
              handleReactionClick(reaction.emoji, reaction.hasReacted)
            }
          >
            <span className={styles.emoji}>{reaction.emoji}</span>
            <AnimatedCount count={reaction.count} />
          </button>

          {/* Rich tooltip on hover */}
          {hoveredReaction === reaction.emoji && (
            <ReactionTooltip
              emoji={reaction.emoji}
              count={reaction.count}
              userIds={reaction.userIds}
              hasReacted={reaction.hasReacted}
              users={reactionUsers?.[reaction.emoji]}
            />
          )}
        </div>
      ))}
    </div>
  );
}
