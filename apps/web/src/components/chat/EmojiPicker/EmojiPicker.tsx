// Emoji picker component (F012)
// Enhanced with search, recently used, category tabs, and keyboard navigation

import { useCallback, useEffect, useRef, useState, useMemo } from "react";
import styles from "./EmojiPicker.module.css";
import {
  EMOJI_DATABASE,
  ALL_EMOJIS,
  searchEmojis,
  getRecentEmojis,
  saveRecentEmoji,
  type EmojiData,
} from "../../../lib/emoji-data";

// Category metadata with icons
const CATEGORIES = [
  { id: "recent", name: "Recent", icon: "🕐" },
  { id: "smileys", name: "Smileys", icon: "😊" },
  { id: "gestures", name: "Gestures", icon: "👋" },
  { id: "hearts", name: "Hearts", icon: "❤️" },
  { id: "objects", name: "Objects", icon: "⭐" },
  { id: "nature", name: "Nature", icon: "🌸" },
  { id: "food", name: "Food", icon: "🍕" },
  { id: "animals", name: "Animals", icon: "🐶" },
];

// Quick reactions - most commonly used
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🎉"];

// ═══════════════════════════════════════════════════════════════
// COMPONENT
// ═══════════════════════════════════════════════════════════════

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

export function EmojiPicker({ onSelect, onClose }: EmojiPickerProps) {
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState("smileys");
  const [recentEmojis, setRecentEmojis] = useState<string[]>([]);
  const [focusedIndex, setFocusedIndex] = useState(-1);

  // Load recent emojis on mount
  useEffect(() => {
    setRecentEmojis(getRecentEmojis());
  }, []);

  // Focus search input on mount
  useEffect(() => {
    const timer = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, []);

  // Get filtered emojis based on search or category
  const displayedEmojis = useMemo(() => {
    if (searchQuery) {
      return searchEmojis(searchQuery);
    }
    if (activeCategory === "recent") {
      return recentEmojis.map((emoji) => ({
        emoji,
        name: "",
        keywords: [],
      }));
    }
    return EMOJI_DATABASE[activeCategory] || [];
  }, [searchQuery, activeCategory, recentEmojis]);

  // Close picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        pickerRef.current &&
        !pickerRef.current.contains(event.target as Node)
      ) {
        onClose();
      }
    };

    const timeoutId = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [onClose]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const emojiCount = displayedEmojis.length;
      const cols = 8; // Grid columns

      switch (event.key) {
        case "Escape":
          onClose();
          break;
        case "ArrowRight":
          event.preventDefault();
          setFocusedIndex((prev) => (prev + 1) % emojiCount);
          break;
        case "ArrowLeft":
          event.preventDefault();
          setFocusedIndex((prev) => (prev - 1 + emojiCount) % emojiCount);
          break;
        case "ArrowDown":
          event.preventDefault();
          setFocusedIndex((prev) => Math.min(prev + cols, emojiCount - 1));
          break;
        case "ArrowUp":
          event.preventDefault();
          setFocusedIndex((prev) => Math.max(prev - cols, 0));
          break;
        case "Enter": {
          const selectedEmoji = displayedEmojis[focusedIndex];
          if (focusedIndex >= 0 && selectedEmoji) {
            event.preventDefault();
            handleEmojiSelect(selectedEmoji.emoji);
          }
          break;
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [displayedEmojis, focusedIndex, onClose]);

  // Scroll focused emoji into view
  useEffect(() => {
    if (focusedIndex >= 0 && gridRef.current) {
      const buttons = gridRef.current.querySelectorAll("button");
      buttons[focusedIndex]?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [focusedIndex]);

  const handleEmojiSelect = useCallback(
    (emoji: string) => {
      saveRecentEmoji(emoji);
      setRecentEmojis(getRecentEmojis());
      onSelect(emoji);
    },
    [onSelect],
  );

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setSearchQuery(e.target.value);
      setFocusedIndex(-1);
    },
    [],
  );

  const handleCategoryClick = useCallback((categoryId: string) => {
    setActiveCategory(categoryId);
    setSearchQuery("");
    setFocusedIndex(-1);
  }, []);

  return (
    <div className={styles.emojiPicker} ref={pickerRef}>
      {/* Search input */}
      <div className={styles.searchContainer}>
        <svg
          className={styles.searchIcon}
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <input
          ref={searchInputRef}
          type="text"
          className={styles.searchInput}
          placeholder="Search emoji..."
          value={searchQuery}
          onChange={handleSearchChange}
          autoComplete="off"
        />
        {searchQuery && (
          <button
            type="button"
            className={styles.clearSearch}
            onClick={() => setSearchQuery("")}
            aria-label="Clear search"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        )}
      </div>

      {/* Category tabs */}
      {!searchQuery && (
        <div className={styles.categoryTabs}>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`${styles.categoryTab} ${activeCategory === cat.id ? styles.activeTab : ""}`}
              onClick={() => handleCategoryClick(cat.id)}
              title={cat.name}
              disabled={cat.id === "recent" && recentEmojis.length === 0}
            >
              {cat.icon}
            </button>
          ))}
        </div>
      )}

      {/* Quick reactions (only show when not searching) */}
      {!searchQuery && activeCategory !== "recent" && (
        <>
          <div className={styles.quickReactions}>
            <div className={styles.sectionLabel}>Quick reactions</div>
            <div className={styles.quickGrid}>
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className={styles.quickEmoji}
                  onClick={() => handleEmojiSelect(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.divider} />
        </>
      )}

      {/* Emoji grid */}
      <div className={styles.emojiContent} ref={gridRef}>
        {searchQuery && (
          <div className={styles.searchResults}>
            <div className={styles.sectionLabel}>
              {displayedEmojis.length > 0
                ? `${displayedEmojis.length} result${displayedEmojis.length !== 1 ? "s" : ""}`
                : "No results found"}
            </div>
          </div>
        )}

        {displayedEmojis.length > 0 ? (
          <div className={styles.emojiGrid}>
            {displayedEmojis.map((emojiData, index) => (
              <button
                key={`${emojiData.emoji}-${index}`}
                type="button"
                className={`${styles.emojiButton} ${index === focusedIndex ? styles.focused : ""}`}
                onClick={() => handleEmojiSelect(emojiData.emoji)}
                title={emojiData.name || undefined}
                onMouseEnter={() => setFocusedIndex(index)}
              >
                {emojiData.emoji}
              </button>
            ))}
          </div>
        ) : searchQuery ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>🔍</span>
            <span className={styles.emptyText}>
              No emoji found for "{searchQuery}"
            </span>
          </div>
        ) : activeCategory === "recent" && recentEmojis.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>🕐</span>
            <span className={styles.emptyText}>No recent emojis yet</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
