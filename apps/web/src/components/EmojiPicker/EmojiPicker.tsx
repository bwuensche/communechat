// Emoji picker component (F012)
// Enhanced with search, recently used, category tabs, and keyboard navigation

import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import styles from './EmojiPicker.module.css';

// ═══════════════════════════════════════════════════════════════
// EMOJI DATA - Structured for search with names and keywords
// ═══════════════════════════════════════════════════════════════

interface EmojiData {
  emoji: string;
  name: string;
  keywords: string[];
}

const EMOJI_DATABASE: Record<string, EmojiData[]> = {
  smileys: [
    { emoji: '😀', name: 'grinning', keywords: ['happy', 'smile', 'joy'] },
    { emoji: '😃', name: 'smiley', keywords: ['happy', 'smile', 'excited'] },
    { emoji: '😄', name: 'smile', keywords: ['happy', 'joy', 'laugh'] },
    { emoji: '😁', name: 'grin', keywords: ['happy', 'teeth', 'smile'] },
    { emoji: '😆', name: 'laughing', keywords: ['happy', 'haha', 'lol'] },
    { emoji: '😅', name: 'sweat smile', keywords: ['nervous', 'awkward', 'relief'] },
    { emoji: '🤣', name: 'rofl', keywords: ['lol', 'laugh', 'funny', 'hilarious'] },
    { emoji: '😂', name: 'joy', keywords: ['laugh', 'cry', 'funny', 'tears'] },
    { emoji: '🙂', name: 'slight smile', keywords: ['okay', 'fine', 'neutral'] },
    { emoji: '🙃', name: 'upside down', keywords: ['silly', 'sarcasm', 'ironic'] },
    { emoji: '😉', name: 'wink', keywords: ['flirt', 'playful', 'kidding'] },
    { emoji: '😊', name: 'blush', keywords: ['happy', 'shy', 'pleased'] },
    { emoji: '😇', name: 'innocent', keywords: ['angel', 'halo', 'good'] },
    { emoji: '🥰', name: 'smiling hearts', keywords: ['love', 'adore', 'affection'] },
    { emoji: '😍', name: 'heart eyes', keywords: ['love', 'crush', 'adore'] },
    { emoji: '🤩', name: 'star struck', keywords: ['wow', 'amazing', 'excited'] },
    { emoji: '😘', name: 'kissing heart', keywords: ['love', 'kiss', 'flirt'] },
    { emoji: '😗', name: 'kissing', keywords: ['kiss', 'love', 'smooch'] },
    { emoji: '😚', name: 'kissing closed eyes', keywords: ['kiss', 'love', 'sweet'] },
    { emoji: '😙', name: 'kissing smiling', keywords: ['kiss', 'happy', 'love'] },
    { emoji: '🥲', name: 'smiling tear', keywords: ['happy', 'sad', 'bittersweet'] },
    { emoji: '😋', name: 'yum', keywords: ['delicious', 'tasty', 'food'] },
    { emoji: '😛', name: 'stuck out tongue', keywords: ['silly', 'playful', 'tease'] },
    { emoji: '😜', name: 'winking tongue', keywords: ['silly', 'crazy', 'fun'] },
    { emoji: '🤪', name: 'zany', keywords: ['crazy', 'wild', 'silly'] },
    { emoji: '😎', name: 'sunglasses', keywords: ['cool', 'awesome', 'chill'] },
    { emoji: '🤓', name: 'nerd', keywords: ['smart', 'geek', 'glasses'] },
    { emoji: '🧐', name: 'monocle', keywords: ['thinking', 'curious', 'inspect'] },
    { emoji: '🤔', name: 'thinking', keywords: ['hmm', 'consider', 'wonder'] },
    { emoji: '🤨', name: 'raised eyebrow', keywords: ['skeptical', 'doubt', 'sus'] },
  ],
  gestures: [
    { emoji: '👋', name: 'wave', keywords: ['hello', 'hi', 'bye', 'goodbye'] },
    { emoji: '🤚', name: 'raised back hand', keywords: ['stop', 'high five'] },
    { emoji: '🖐️', name: 'hand splayed', keywords: ['five', 'stop', 'high five'] },
    { emoji: '✋', name: 'raised hand', keywords: ['stop', 'high five', 'halt'] },
    { emoji: '🖖', name: 'vulcan', keywords: ['spock', 'star trek', 'peace'] },
    { emoji: '👌', name: 'ok', keywords: ['okay', 'perfect', 'nice', 'good'] },
    { emoji: '🤌', name: 'pinched fingers', keywords: ['italian', 'chef', 'what'] },
    { emoji: '🤏', name: 'pinching', keywords: ['small', 'tiny', 'little'] },
    { emoji: '✌️', name: 'victory', keywords: ['peace', 'two', 'v'] },
    { emoji: '🤞', name: 'crossed fingers', keywords: ['luck', 'hope', 'wish'] },
    { emoji: '🤟', name: 'love you', keywords: ['ily', 'rock', 'sign language'] },
    { emoji: '🤘', name: 'rock on', keywords: ['metal', 'rock', 'devil horns'] },
    { emoji: '🤙', name: 'call me', keywords: ['phone', 'shaka', 'hang loose'] },
    { emoji: '👈', name: 'point left', keywords: ['direction', 'that way'] },
    { emoji: '👉', name: 'point right', keywords: ['direction', 'this way'] },
    { emoji: '👆', name: 'point up', keywords: ['direction', 'above', 'look'] },
    { emoji: '👇', name: 'point down', keywords: ['direction', 'below'] },
    { emoji: '☝️', name: 'index up', keywords: ['one', 'point', 'attention'] },
    { emoji: '👍', name: 'thumbs up', keywords: ['yes', 'good', 'like', 'approve'] },
    { emoji: '👎', name: 'thumbs down', keywords: ['no', 'bad', 'dislike', 'disapprove'] },
    { emoji: '✊', name: 'fist', keywords: ['power', 'punch', 'solidarity'] },
    { emoji: '👊', name: 'fist bump', keywords: ['punch', 'bro', 'fight'] },
    { emoji: '🤛', name: 'left fist', keywords: ['bump', 'punch'] },
    { emoji: '🤜', name: 'right fist', keywords: ['bump', 'punch'] },
    { emoji: '👏', name: 'clap', keywords: ['applause', 'bravo', 'congrats'] },
    { emoji: '🙌', name: 'raised hands', keywords: ['celebrate', 'hooray', 'praise'] },
    { emoji: '🤝', name: 'handshake', keywords: ['deal', 'agreement', 'partner'] },
    { emoji: '🙏', name: 'pray', keywords: ['please', 'thanks', 'hope', 'namaste'] },
    { emoji: '💪', name: 'flexed biceps', keywords: ['strong', 'muscle', 'workout'] },
    { emoji: '🫶', name: 'heart hands', keywords: ['love', 'care', 'support'] },
  ],
  hearts: [
    { emoji: '❤️', name: 'red heart', keywords: ['love', 'like', 'romance'] },
    { emoji: '🧡', name: 'orange heart', keywords: ['love', 'care', 'warm'] },
    { emoji: '💛', name: 'yellow heart', keywords: ['love', 'friendship', 'happy'] },
    { emoji: '💚', name: 'green heart', keywords: ['love', 'nature', 'envy'] },
    { emoji: '💙', name: 'blue heart', keywords: ['love', 'trust', 'calm'] },
    { emoji: '💜', name: 'purple heart', keywords: ['love', 'luxury', 'support'] },
    { emoji: '🖤', name: 'black heart', keywords: ['love', 'dark', 'sorrow'] },
    { emoji: '🤍', name: 'white heart', keywords: ['love', 'pure', 'clean'] },
    { emoji: '🤎', name: 'brown heart', keywords: ['love', 'earth', 'warm'] },
    { emoji: '💔', name: 'broken heart', keywords: ['sad', 'heartbreak', 'pain'] },
    { emoji: '❤️‍🔥', name: 'heart fire', keywords: ['love', 'passion', 'lust'] },
    { emoji: '❤️‍🩹', name: 'mending heart', keywords: ['healing', 'recovery', 'care'] },
    { emoji: '💕', name: 'two hearts', keywords: ['love', 'romance', 'couple'] },
    { emoji: '💞', name: 'revolving hearts', keywords: ['love', 'affection'] },
    { emoji: '💓', name: 'beating heart', keywords: ['love', 'heartbeat', 'alive'] },
    { emoji: '💗', name: 'growing heart', keywords: ['love', 'affection', 'care'] },
    { emoji: '💖', name: 'sparkling heart', keywords: ['love', 'magic', 'special'] },
    { emoji: '💘', name: 'heart arrow', keywords: ['love', 'cupid', 'romance'] },
    { emoji: '💝', name: 'heart ribbon', keywords: ['love', 'gift', 'valentine'] },
    { emoji: '💟', name: 'heart decoration', keywords: ['love', 'cute', 'affection'] },
  ],
  objects: [
    { emoji: '⭐', name: 'star', keywords: ['favorite', 'special', 'rating'] },
    { emoji: '🌟', name: 'glowing star', keywords: ['special', 'shine', 'bright'] },
    { emoji: '✨', name: 'sparkles', keywords: ['magic', 'shine', 'clean', 'new'] },
    { emoji: '💥', name: 'boom', keywords: ['explosion', 'crash', 'collision'] },
    { emoji: '🔥', name: 'fire', keywords: ['hot', 'lit', 'awesome', 'trending'] },
    { emoji: '🎉', name: 'party', keywords: ['celebrate', 'congrats', 'hooray'] },
    { emoji: '🎊', name: 'confetti ball', keywords: ['party', 'celebrate', 'fun'] },
    { emoji: '🎈', name: 'balloon', keywords: ['party', 'birthday', 'celebrate'] },
    { emoji: '🎁', name: 'gift', keywords: ['present', 'birthday', 'surprise'] },
    { emoji: '🏆', name: 'trophy', keywords: ['winner', 'champion', 'prize'] },
    { emoji: '🥇', name: 'gold medal', keywords: ['first', 'winner', 'best'] },
    { emoji: '🥈', name: 'silver medal', keywords: ['second', 'runner up'] },
    { emoji: '🥉', name: 'bronze medal', keywords: ['third', 'place'] },
    { emoji: '⚽', name: 'soccer', keywords: ['football', 'sports', 'ball'] },
    { emoji: '🏀', name: 'basketball', keywords: ['sports', 'ball', 'hoop'] },
    { emoji: '🎮', name: 'video game', keywords: ['gaming', 'controller', 'play'] },
    { emoji: '🎲', name: 'dice', keywords: ['game', 'chance', 'luck', 'random'] },
    { emoji: '🎯', name: 'bullseye', keywords: ['target', 'goal', 'accurate'] },
    { emoji: '🎵', name: 'music note', keywords: ['song', 'melody', 'sound'] },
    { emoji: '🎶', name: 'music notes', keywords: ['song', 'melody', 'sound'] },
    { emoji: '💡', name: 'lightbulb', keywords: ['idea', 'bright', 'think'] },
    { emoji: '📌', name: 'pushpin', keywords: ['pin', 'location', 'important'] },
    { emoji: '📍', name: 'round pushpin', keywords: ['location', 'map', 'place'] },
    { emoji: '✅', name: 'check', keywords: ['done', 'complete', 'yes', 'correct'] },
    { emoji: '❌', name: 'cross mark', keywords: ['no', 'wrong', 'delete', 'cancel'] },
    { emoji: '❓', name: 'question', keywords: ['what', 'huh', 'confused'] },
    { emoji: '❗', name: 'exclamation', keywords: ['important', 'alert', 'warning'] },
    { emoji: '💯', name: 'hundred', keywords: ['perfect', 'score', 'full'] },
    { emoji: '🚀', name: 'rocket', keywords: ['launch', 'fast', 'space', 'ship'] },
    { emoji: '💎', name: 'gem', keywords: ['diamond', 'precious', 'valuable'] },
  ],
};

// Flatten all emojis for search
const ALL_EMOJIS: EmojiData[] = Object.values(EMOJI_DATABASE).flat();

// Category metadata with icons
const CATEGORIES = [
  { id: 'recent', name: 'Recent', icon: '🕐' },
  { id: 'smileys', name: 'Smileys', icon: '😊' },
  { id: 'gestures', name: 'Gestures', icon: '👋' },
  { id: 'hearts', name: 'Hearts', icon: '❤️' },
  { id: 'objects', name: 'Objects', icon: '⭐' },
];

// Quick reactions - most commonly used
const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];

// localStorage key for recently used emojis
const RECENT_EMOJIS_KEY = 'commune_recent_emojis';
const MAX_RECENT = 16;

// ═══════════════════════════════════════════════════════════════
// HELPER FUNCTIONS
// ═══════════════════════════════════════════════════════════════

function getRecentEmojis(): string[] {
  try {
    const stored = localStorage.getItem(RECENT_EMOJIS_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

function saveRecentEmoji(emoji: string): void {
  try {
    const recent = getRecentEmojis();
    const updated = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore localStorage errors
  }
}

function fuzzySearch(query: string, emojis: EmojiData[]): EmojiData[] {
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return emojis;

  return emojis.filter((e) => {
    const nameMatch = e.name.toLowerCase().includes(lowerQuery);
    const keywordMatch = e.keywords.some((k) => k.toLowerCase().includes(lowerQuery));
    return nameMatch || keywordMatch;
  });
}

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

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('smileys');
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
      return fuzzySearch(searchQuery, ALL_EMOJIS);
    }
    if (activeCategory === 'recent') {
      return recentEmojis.map((emoji) => ({
        emoji,
        name: '',
        keywords: [],
      }));
    }
    return EMOJI_DATABASE[activeCategory] || [];
  }, [searchQuery, activeCategory, recentEmojis]);

  // Close picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 100);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const emojiCount = displayedEmojis.length;
      const cols = 8; // Grid columns

      switch (event.key) {
        case 'Escape':
          onClose();
          break;
        case 'ArrowRight':
          event.preventDefault();
          setFocusedIndex((prev) => (prev + 1) % emojiCount);
          break;
        case 'ArrowLeft':
          event.preventDefault();
          setFocusedIndex((prev) => (prev - 1 + emojiCount) % emojiCount);
          break;
        case 'ArrowDown':
          event.preventDefault();
          setFocusedIndex((prev) => Math.min(prev + cols, emojiCount - 1));
          break;
        case 'ArrowUp':
          event.preventDefault();
          setFocusedIndex((prev) => Math.max(prev - cols, 0));
          break;
        case 'Enter':
          if (focusedIndex >= 0 && focusedIndex < emojiCount) {
            event.preventDefault();
            handleEmojiSelect(displayedEmojis[focusedIndex].emoji);
          }
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [displayedEmojis, focusedIndex, onClose]);

  // Scroll focused emoji into view
  useEffect(() => {
    if (focusedIndex >= 0 && gridRef.current) {
      const buttons = gridRef.current.querySelectorAll('button');
      buttons[focusedIndex]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [focusedIndex]);

  const handleEmojiSelect = useCallback(
    (emoji: string) => {
      saveRecentEmoji(emoji);
      setRecentEmojis(getRecentEmojis());
      onSelect(emoji);
    },
    [onSelect]
  );

  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(e.target.value);
    setFocusedIndex(-1);
  }, []);

  const handleCategoryClick = useCallback((categoryId: string) => {
    setActiveCategory(categoryId);
    setSearchQuery('');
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
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
          >
            ×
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
              className={`${styles.categoryTab} ${activeCategory === cat.id ? styles.activeTab : ''}`}
              onClick={() => handleCategoryClick(cat.id)}
              title={cat.name}
              disabled={cat.id === 'recent' && recentEmojis.length === 0}
            >
              {cat.icon}
            </button>
          ))}
        </div>
      )}

      {/* Quick reactions (only show when not searching) */}
      {!searchQuery && activeCategory !== 'recent' && (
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
                ? `${displayedEmojis.length} result${displayedEmojis.length !== 1 ? 's' : ''}`
                : 'No results found'}
            </div>
          </div>
        )}

        {displayedEmojis.length > 0 ? (
          <div className={styles.emojiGrid}>
            {displayedEmojis.map((emojiData, index) => (
              <button
                key={`${emojiData.emoji}-${index}`}
                type="button"
                className={`${styles.emojiButton} ${index === focusedIndex ? styles.focused : ''}`}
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
            <span className={styles.emptyText}>No emoji found for "{searchQuery}"</span>
          </div>
        ) : activeCategory === 'recent' && recentEmojis.length === 0 ? (
          <div className={styles.emptyState}>
            <span className={styles.emptyIcon}>🕐</span>
            <span className={styles.emptyText}>No recent emojis yet</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
