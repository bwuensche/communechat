// DMMentionAutocomplete component (F036)
// Auto-suggest popup for @mentions in DM composer
// Uses local participant list instead of API calls (DMs have max 10 participants)

import { useEffect, useRef, useCallback, useMemo } from "react";
import styles from "../../chat/MentionAutocomplete/MentionAutocomplete.module.css";

// Participant type from the DM store
interface Participant {
  userId: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

interface DMMentionAutocompleteProps {
  /** The search query (text after the @) */
  query: string;
  /** Position for the popup */
  position: { top: number; left: number };
  /** Currently selected index */
  selectedIndex: number;
  /** Conversation participants to search */
  participants: Participant[];
  /** Current user ID (to exclude from suggestions) */
  currentUserId: string | undefined;
  /** Called when a member is selected - passes username */
  onSelect: (username: string) => void;
  /** Called when the popup should close */
  onClose: () => void;
  /** Called to update the selected index */
  onSelectedIndexChange: (index: number) => void;
}

export function DMMentionAutocomplete({
  query,
  position,
  selectedIndex,
  participants,
  currentUserId,
  onSelect,
  onClose,
  onSelectedIndexChange,
}: DMMentionAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  // Filter participants by query (case-insensitive prefix match)
  const filteredParticipants = useMemo(() => {
    const queryLower = query.toLowerCase();
    return participants
      .filter((p) => {
        // Exclude current user
        if (p.userId === currentUserId) return false;
        // Match by username or display name prefix
        return (
          p.username.toLowerCase().startsWith(queryLower) ||
          (p.displayName && p.displayName.toLowerCase().startsWith(queryLower))
        );
      })
      .slice(0, 8);
  }, [participants, query, currentUserId]);

  // Handle click outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        onClose();
      }
    };

    const timeoutId = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
    }, 50);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [onClose]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          onSelectedIndexChange(
            Math.min(selectedIndex + 1, filteredParticipants.length - 1),
          );
          break;
        case "ArrowUp":
          event.preventDefault();
          onSelectedIndexChange(Math.max(selectedIndex - 1, 0));
          break;
        case "Enter":
        case "Tab": {
          const selectedMember = filteredParticipants[selectedIndex];
          if (
            filteredParticipants.length > 0 &&
            selectedIndex >= 0 &&
            selectedMember
          ) {
            event.preventDefault();
            onSelect(selectedMember.username);
          }
          break;
        }
        case "Escape":
          event.preventDefault();
          onClose();
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    filteredParticipants,
    selectedIndex,
    onSelect,
    onClose,
    onSelectedIndexChange,
  ]);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedIndex >= 0 && containerRef.current) {
      const items = containerRef.current.querySelectorAll(
        "[data-mention-item]",
      );
      items[selectedIndex]?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [selectedIndex]);

  const handleItemClick = useCallback(
    (username: string) => {
      onSelect(username);
    },
    [onSelect],
  );

  const handleItemHover = useCallback(
    (index: number) => {
      onSelectedIndexChange(index);
    },
    [onSelectedIndexChange],
  );

  // Don't render if no results
  if (filteredParticipants.length === 0) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      className={styles.autocomplete}
      style={{ top: position.top, left: position.left }}
      role="listbox"
      aria-label="Member suggestions"
    >
      {filteredParticipants.map((participant, index) => (
        <button
          key={participant.userId}
          type="button"
          data-mention-item
          className={`${styles.option} ${index === selectedIndex ? styles.selected : ""}`}
          onClick={() => handleItemClick(participant.username)}
          onMouseEnter={() => handleItemHover(index)}
          role="option"
          aria-selected={index === selectedIndex}
        >
          <ParticipantAvatar participant={participant} />
          <div className={styles.memberInfo}>
            <span className={styles.displayName}>
              {participant.displayName || participant.username}
            </span>
            <span className={styles.username}>@{participant.username}</span>
          </div>
        </button>
      ))}
    </div>
  );
}

// Avatar component for participants
function ParticipantAvatar({ participant }: { participant: Participant }) {
  if (participant.avatarUrl) {
    return (
      <img
        src={participant.avatarUrl}
        alt=""
        className={styles.avatar}
        loading="lazy"
      />
    );
  }

  // Fallback: first letter of display name or username
  const name = participant.displayName || participant.username;
  const initial = name.charAt(0).toUpperCase();
  return <div className={styles.avatarFallback}>{initial}</div>;
}
