// MentionAutocomplete component (F036)
// Auto-suggest popup for @mentions in message composer

import { useEffect, useRef, useCallback } from "react";
import {
  useMentionSearch,
  type MemberSearchResult,
} from "../../../hooks/useMentionSearch";
import styles from "./MentionAutocomplete.module.css";

const MAX_RESULTS = 8;

interface MentionAutocompleteProps {
  /** The search query (text after the @) */
  query: string;
  /** Position for the popup */
  position: { top: number; left: number };
  /** Currently selected index */
  selectedIndex: number;
  /** Server ID to search members in */
  serverId: string | undefined;
  /** Called when a member is selected - passes username */
  onSelect: (username: string) => void;
  /** Called when the popup should close */
  onClose: () => void;
  /** Called to update the selected index */
  onSelectedIndexChange: (index: number) => void;
}

export function MentionAutocomplete({
  query,
  position,
  selectedIndex,
  serverId,
  onSelect,
  onClose,
  onSelectedIndexChange,
}: MentionAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  // Fetch members matching the query
  const { results, isLoading } = useMentionSearch({
    serverId,
    query,
    enabled: !!serverId,
    debounceMs: 100,
  });

  // Limit results to max
  const displayResults = results.slice(0, MAX_RESULTS);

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

    // Delay adding listener to avoid immediate close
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
            Math.min(selectedIndex + 1, displayResults.length - 1),
          );
          break;
        case "ArrowUp":
          event.preventDefault();
          onSelectedIndexChange(Math.max(selectedIndex - 1, 0));
          break;
        case "Enter":
        case "Tab": {
          const selectedMember = displayResults[selectedIndex];
          if (
            displayResults.length > 0 &&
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
  }, [displayResults, selectedIndex, onSelect, onClose, onSelectedIndexChange]);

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

  // Show loading state
  if (isLoading && displayResults.length === 0) {
    return (
      <div
        ref={containerRef}
        className={styles.autocomplete}
        style={{ top: position.top, left: position.left }}
        role="listbox"
        aria-label="Member suggestions"
      >
        <div className={styles.loading}>Searching...</div>
      </div>
    );
  }

  // Don't render if no results
  if (displayResults.length === 0) {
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
      {displayResults.map((member, index) => (
        <button
          key={member.userId}
          type="button"
          data-mention-item
          className={`${styles.option} ${index === selectedIndex ? styles.selected : ""}`}
          onClick={() => handleItemClick(member.username)}
          onMouseEnter={() => handleItemHover(index)}
          role="option"
          aria-selected={index === selectedIndex}
        >
          <MemberAvatar member={member} />
          <div className={styles.memberInfo}>
            <span className={styles.displayName}>{member.displayName}</span>
            <span className={styles.username}>@{member.username}</span>
            {member.nickname && member.nickname !== member.displayName && (
              <span className={styles.nickname}>({member.nickname})</span>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}

// Avatar component for members
function MemberAvatar({ member }: { member: MemberSearchResult }) {
  if (member.avatarUrl) {
    return (
      <img
        src={member.avatarUrl}
        alt=""
        className={styles.avatar}
        loading="lazy"
      />
    );
  }

  // Fallback: first letter of display name
  const initial = member.displayName.charAt(0).toUpperCase();
  return <div className={styles.avatarFallback}>{initial}</div>;
}
