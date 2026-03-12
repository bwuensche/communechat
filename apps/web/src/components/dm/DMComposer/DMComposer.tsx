import { useState, useRef, useCallback, useEffect } from "react";
import { useDMStore } from "../../../stores/dms";
import { useAuthStore } from "../../../stores/auth";
import { EmojiPicker } from "../../chat/EmojiPicker";
import { EmojiAutocomplete } from "../../chat/EmojiAutocomplete";
import { DMMentionAutocomplete } from "../DMMentionAutocomplete";
import { convertShortcodes } from "../../../lib/emoji-data";
import { useComposerAutocomplete } from "../../../hooks/useComposerAutocomplete";
import styles from "./DMComposer.module.css";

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

  const calculateAutocompletePosition = useCallback(() => {
    return { top: -8, left: 0 };
  }, []);

  const autocompletes = useComposerAutocomplete({
    textareaRef,
    content,
    setContent,
    calculatePosition: calculateAutocompletePosition,
    mentionEnabled: participants.length > 0,
  });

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

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    if (value.length <= MAX_LENGTH) {
      setContent(value);
      if (value.length > 0) {
        handleTyping();
      }
      const cursorPos = e.target.selectionStart;
      autocompletes.detectPatterns(value, cursorPos);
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

  const toggleEmojiPicker = useCallback(() => {
    setShowEmojiPicker((prev) => !prev);
  }, []);

  const closeEmojiPicker = useCallback(() => {
    setShowEmojiPicker(false);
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
    if (autocompletes.isAnyOpen) {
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
        {autocompletes.mention.state?.isOpen && participants.length > 0 && (
          <DMMentionAutocomplete
            query={autocompletes.mention.state.query}
            position={autocompletes.mention.state.position}
            selectedIndex={autocompletes.mention.state.selectedIndex}
            participants={participants}
            currentUserId={currentUser?.id}
            onSelect={autocompletes.mention.handleSelect}
            onClose={autocompletes.mention.close}
            onSelectedIndexChange={autocompletes.mention.updateIndex}
          />
        )}
        {/* Emoji autocomplete popup */}
        {autocompletes.emoji.state?.isOpen && (
          <EmojiAutocomplete
            query={autocompletes.emoji.state.query}
            position={autocompletes.emoji.state.position}
            selectedIndex={autocompletes.emoji.state.selectedIndex}
            onSelect={autocompletes.emoji.handleSelect}
            onClose={autocompletes.emoji.close}
            onSelectedIndexChange={autocompletes.emoji.updateIndex}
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
