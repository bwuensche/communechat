// EmojiAutocomplete component (F012-messages)
// Auto-suggest popup for :emoji: shortcodes in message composer

import { useEffect, useRef, useCallback } from "react";
import { searchEmojis, type EmojiData } from "../../../lib/emoji-data";
import styles from "./EmojiAutocomplete.module.css";

const MAX_RESULTS = 8;

interface EmojiAutocompleteProps {
  /** The search query (text after the colon) */
  query: string;
  /** Position for the popup */
  position: { top: number; left: number };
  /** Currently selected index */
  selectedIndex: number;
  /** Called when an emoji is selected */
  onSelect: (emoji: string) => void;
  /** Called when the popup should close */
  onClose: () => void;
  /** Called to update the selected index */
  onSelectedIndexChange: (index: number) => void;
}

export function EmojiAutocomplete({
  query,
  position,
  selectedIndex,
  onSelect,
  onClose,
  onSelectedIndexChange,
}: EmojiAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const results = searchEmojis(query).slice(0, MAX_RESULTS);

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
            Math.min(selectedIndex + 1, results.length - 1),
          );
          break;
        case "ArrowUp":
          event.preventDefault();
          onSelectedIndexChange(Math.max(selectedIndex - 1, 0));
          break;
        case "Enter":
        case "Tab": {
          const selectedEmoji = results[selectedIndex];
          if (results.length > 0 && selectedIndex >= 0 && selectedEmoji) {
            event.preventDefault();
            onSelect(selectedEmoji.emoji);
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
  }, [results, selectedIndex, onSelect, onClose, onSelectedIndexChange]);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedIndex >= 0 && containerRef.current) {
      const items = containerRef.current.querySelectorAll("[data-emoji-item]");
      items[selectedIndex]?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [selectedIndex]);

  const handleItemClick = useCallback(
    (emoji: string) => {
      onSelect(emoji);
    },
    [onSelect],
  );

  const handleItemHover = useCallback(
    (index: number) => {
      onSelectedIndexChange(index);
    },
    [onSelectedIndexChange],
  );

  // Don't render if no results or query too short
  if (results.length === 0 || query.length < 2) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      className={styles.autocomplete}
      style={{ top: position.top, left: position.left }}
      role="listbox"
      aria-label="Emoji suggestions"
    >
      {results.map((emojiData, index) => (
        <button
          key={`${emojiData.emoji}-${index}`}
          type="button"
          data-emoji-item
          className={`${styles.option} ${index === selectedIndex ? styles.selected : ""}`}
          onClick={() => handleItemClick(emojiData.emoji)}
          onMouseEnter={() => handleItemHover(index)}
          role="option"
          aria-selected={index === selectedIndex}
        >
          <span className={styles.emoji}>{emojiData.emoji}</span>
          <span className={styles.name}>:{emojiData.name}:</span>
        </button>
      ))}
    </div>
  );
}
