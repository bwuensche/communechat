import { useState, useRef, useCallback, useEffect } from "react";
import { useDMStore } from "../../../stores/dms";
import { useAuthStore } from "../../../stores/auth";
import { EmojiPicker } from "../../chat/EmojiPicker";
import { EmojiAutocomplete } from "../../chat/EmojiAutocomplete";
import { DMMentionAutocomplete } from "../DMMentionAutocomplete";
import { convertShortcodes } from "../../../lib/emoji-data";
import styles from "./DMComposer.module.css";

// State for emoji autocomplete
interface AutocompleteState {
  isOpen: boolean;
  query: string;
  position: { top: number; left: number };
  selectedIndex: number;
  colonPosition: number;
}

// State for mention autocomplete (F036)
interface MentionAutocompleteState {
  isOpen: boolean;
  query: string;
  position: { top: number; left: number };
  selectedIndex: number;
  atPosition: number; // Position of the @ that started the query
}

interface DMComposerProps {
  conversationId: string;
  placeholder?: string;
  disabled?: boolean;
}

const MAX_LENGTH = 2000;
const TYPING_TIMEOUT = 3000;

export function DMComposer({
  conversationId,
  placeholder,
  disabled,
}: DMComposerProps) {
  const { sendMessage, startTyping, currentConversation } = useDMStore();
  const { user: currentUser } = useAuthStore();
  const [content, setContent] = useState("");
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(
    null,
  );
  // Mention autocomplete state (F036)
  const [mentionAutocomplete, setMentionAutocomplete] =
    useState<MentionAutocompleteState | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastTypingRef = useRef<number>(0);

  // Get participants for mention autocomplete (F036)
  const participants =
    currentConversation?.participants.map((p) => ({
      userId: p.user.id,
      username: p.user.username,
      displayName: p.user.displayName,
      avatarUrl: p.user.avatarUrl,
    })) || [];

  // Auto-resize textarea
  const adjustHeight = useCallback(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
      textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    }
  }, []);

  useEffect(() => {
    adjustHeight();
  }, [content, adjustHeight]);

  const handleTyping = useCallback(() => {
    const now = Date.now();
    if (now - lastTypingRef.current > TYPING_TIMEOUT) {
      startTyping(conversationId);
      lastTypingRef.current = now;
    }

    // Reset typing timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    typingTimeoutRef.current = setTimeout(() => {
      lastTypingRef.current = 0;
    }, TYPING_TIMEOUT);
  }, [conversationId, startTyping]);

  // Calculate autocomplete position
  const calculateAutocompletePosition = useCallback(() => {
    return { top: -8, left: 0 };
  }, []);

  // Detect :emoji pattern for autocomplete
  const detectEmojiPattern = useCallback(
    (text: string, cursorPos: number) => {
      const beforeCursor = text.substring(0, cursorPos);
      const match = beforeCursor.match(/(?:^|[\s\n])(:([a-z0-9_+-]*))$/i);

      if (match && match[2] !== undefined) {
        const query = match[2];
        const colonPosition = beforeCursor.lastIndexOf(":");

        if (query.length >= 2) {
          setAutocomplete({
            isOpen: true,
            query,
            position: calculateAutocompletePosition(),
            selectedIndex: 0,
            colonPosition,
          });
          return;
        }
      }
      setAutocomplete(null);
    },
    [calculateAutocompletePosition],
  );

  // Detect @mention pattern for autocomplete (F036)
  const detectMentionPattern = useCallback(
    (text: string, cursorPos: number) => {
      // Only detect if we have participants
      if (participants.length === 0) return;

      // Look backwards from cursor for @username pattern
      const beforeCursor = text.substring(0, cursorPos);

      // Match @ after whitespace/start, followed by partial username (0-32 chars)
      const match = beforeCursor.match(/(?:^|[\s\n])@([a-zA-Z0-9_]{0,32})$/);

      if (match && match[1] !== undefined) {
        const query = match[1];
        const atPosition = beforeCursor.lastIndexOf("@");

        setMentionAutocomplete({
          isOpen: true,
          query,
          position: calculateAutocompletePosition(),
          selectedIndex: 0,
          atPosition,
        });
        return;
      }

      // Close mention autocomplete if pattern doesn't match
      setMentionAutocomplete(null);
    },
    [participants.length, calculateAutocompletePosition],
  );

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    if (value.length <= MAX_LENGTH) {
      setContent(value);
      if (value.length > 0) {
        handleTyping();
      }
      const cursorPos = e.target.selectionStart;

      // Check for @mention autocomplete (F036)
      // Only if no emoji autocomplete is open
      if (!autocomplete?.isOpen) {
        detectMentionPattern(value, cursorPos);
      } else {
        setMentionAutocomplete(null);
      }

      // Check for emoji autocomplete
      // Only if no mention autocomplete is open
      if (!mentionAutocomplete?.isOpen) {
        detectEmojiPattern(value, cursorPos);
      }
    }
  };

  // Handle emoji selection from picker
  const handleEmojiSelect = useCallback(
    (emoji: string) => {
      const textarea = textareaRef.current;
      if (!textarea) {
        setContent((prev) => prev + emoji);
        setShowEmojiPicker(false);
        return;
      }

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const newContent =
        content.substring(0, start) + emoji + content.substring(end);
      setContent(newContent);
      setShowEmojiPicker(false);

      requestAnimationFrame(() => {
        textarea.focus();
        const newCursorPos = start + emoji.length;
        textarea.setSelectionRange(newCursorPos, newCursorPos);
      });
    },
    [content],
  );

  // Handle emoji selection from autocomplete
  const handleAutocompleteSelect = useCallback(
    (emoji: string) => {
      if (!autocomplete) return;

      const textarea = textareaRef.current;
      const colonPos = autocomplete.colonPosition;
      const beforeColon = content.substring(0, colonPos);
      const afterCursor = content.substring(
        colonPos + autocomplete.query.length + 1,
      );
      const newContent = beforeColon + emoji + afterCursor;

      setContent(newContent);
      setAutocomplete(null);

      if (textarea) {
        requestAnimationFrame(() => {
          textarea.focus();
          const newCursorPos = colonPos + emoji.length;
          textarea.setSelectionRange(newCursorPos, newCursorPos);
        });
      }
    },
    [autocomplete, content],
  );

  const toggleEmojiPicker = useCallback(() => {
    setShowEmojiPicker((prev) => !prev);
  }, []);

  const closeEmojiPicker = useCallback(() => {
    setShowEmojiPicker(false);
  }, []);

  const closeAutocomplete = useCallback(() => {
    setAutocomplete(null);
  }, []);

  const updateAutocompleteIndex = useCallback((index: number) => {
    setAutocomplete((prev) =>
      prev ? { ...prev, selectedIndex: index } : null,
    );
  }, []);

  // Handle mention selection from autocomplete (F036)
  const handleMentionSelect = useCallback(
    (username: string) => {
      if (!mentionAutocomplete) return;

      const textarea = textareaRef.current;
      const atPos = mentionAutocomplete.atPosition;

      // Replace @query with @username (add trailing space)
      const beforeAt = content.substring(0, atPos);
      const afterCursor = content.substring(
        atPos + mentionAutocomplete.query.length + 1, // +1 for the @
      );
      const newContent = `${beforeAt}@${username} ${afterCursor}`;

      setContent(newContent);
      setMentionAutocomplete(null);

      // Restore focus and set cursor position after mention
      if (textarea) {
        requestAnimationFrame(() => {
          textarea.focus();
          const newCursorPos = atPos + username.length + 2; // @username + space
          textarea.setSelectionRange(newCursorPos, newCursorPos);
        });
      }
    },
    [mentionAutocomplete, content],
  );

  // Close mention autocomplete
  const closeMentionAutocomplete = useCallback(() => {
    setMentionAutocomplete(null);
  }, []);

  // Update mention autocomplete selected index
  const updateMentionAutocompleteIndex = useCallback((index: number) => {
    setMentionAutocomplete((prev) =>
      prev ? { ...prev, selectedIndex: index } : null,
    );
  }, []);

  const handleSend = () => {
    // Convert :shortcodes: to emoji before sending
    const trimmedContent = convertShortcodes(content.trim());
    if (trimmedContent && !disabled) {
      sendMessage(conversationId, trimmedContent);
      setContent("");
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // If autocomplete is open, let it handle navigation keys
    if (autocomplete?.isOpen || mentionAutocomplete?.isOpen) {
      if (["ArrowUp", "ArrowDown", "Enter", "Tab", "Escape"].includes(e.key)) {
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const remainingChars = MAX_LENGTH - content.length;
  const showCharCount = remainingChars <= 100;

  return (
    <div className={styles.composer}>
      <div className={styles.inputContainer} ref={inputContainerRef}>
        {/* Mention autocomplete popup (F036) */}
        {mentionAutocomplete?.isOpen && participants.length > 0 && (
          <DMMentionAutocomplete
            query={mentionAutocomplete.query}
            position={mentionAutocomplete.position}
            selectedIndex={mentionAutocomplete.selectedIndex}
            participants={participants}
            currentUserId={currentUser?.id}
            onSelect={handleMentionSelect}
            onClose={closeMentionAutocomplete}
            onSelectedIndexChange={updateMentionAutocompleteIndex}
          />
        )}
        {/* Emoji autocomplete popup */}
        {autocomplete?.isOpen && (
          <EmojiAutocomplete
            query={autocomplete.query}
            position={autocomplete.position}
            selectedIndex={autocomplete.selectedIndex}
            onSelect={handleAutocompleteSelect}
            onClose={closeAutocomplete}
            onSelectedIndexChange={updateAutocompleteIndex}
          />
        )}
        <textarea
          ref={textareaRef}
          className={styles.input}
          placeholder={placeholder || "Type a message..."}
          value={content}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          rows={1}
        />
        <div className={styles.actions}>
          {showCharCount && (
            <span
              className={`${styles.charCount} ${remainingChars <= 50 ? styles.charCountWarning : ""}`}
            >
              {remainingChars}
            </span>
          )}
          <div className={styles.emojiPickerWrapper}>
            <button
              type="button"
              className={styles.emojiButton}
              onClick={toggleEmojiPicker}
              disabled={disabled}
              aria-label="Add emoji"
              title="Add emoji (type :emoji: for shortcodes)"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M8 14s1.5 2 4 2 4-2 4-2" />
                <line x1="9" y1="9" x2="9.01" y2="9" />
                <line x1="15" y1="9" x2="15.01" y2="9" />
              </svg>
            </button>
            {showEmojiPicker && (
              <div className={styles.emojiPickerPopover}>
                <EmojiPicker
                  onSelect={handleEmojiSelect}
                  onClose={closeEmojiPicker}
                />
              </div>
            )}
          </div>
          <button
            className={styles.sendButton}
            onClick={handleSend}
            disabled={!content.trim() || disabled}
            type="button"
            title="Send message"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M3 10L17 3L10 17L9 11L3 10Z" fill="currentColor" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
