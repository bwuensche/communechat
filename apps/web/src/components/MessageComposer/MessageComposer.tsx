// MessageComposer component (F004c)

import { useState, useRef, useCallback, useEffect } from 'react';
import { useMessagesStore } from '../../stores/messages';
import styles from './MessageComposer.module.css';

interface MessageComposerProps {
  channelId: string;
  channelName: string;
  disabled?: boolean;
}

const MAX_CONTENT_LENGTH = 2000;
const TYPING_DEBOUNCE_MS = 3000;

export function MessageComposer({
  channelId,
  channelName,
  disabled = false,
}: MessageComposerProps) {
  const [content, setContent] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);

  const { sendMessage, startTyping, stopTyping } = useMessagesStore();

  // Auto-resize textarea
  const adjustTextareaHeight = useCallback(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    }
  }, []);

  // Handle typing indicator
  const handleTypingStart = useCallback(() => {
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      startTyping(channelId);
    }

    // Clear existing timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    // Set new timeout to stop typing
    typingTimeoutRef.current = setTimeout(() => {
      if (isTypingRef.current) {
        isTypingRef.current = false;
        stopTyping(channelId);
      }
    }, TYPING_DEBOUNCE_MS);
  }, [channelId, startTyping, stopTyping]);

  // Stop typing on unmount or channel change
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      if (isTypingRef.current) {
        stopTyping(channelId);
      }
    };
  }, [channelId, stopTyping]);

  // Handle input change
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newContent = e.target.value;
    if (newContent.length <= MAX_CONTENT_LENGTH) {
      setContent(newContent);
      adjustTextareaHeight();
      if (newContent.length > 0) {
        handleTypingStart();
      }
    }
  };

  // Handle key press
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter to send (without shift)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  // Handle submit
  const handleSubmit = () => {
    const trimmedContent = content.trim();
    if (!trimmedContent || disabled) return;

    // Stop typing indicator
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      stopTyping(channelId);
    }

    // Send message
    sendMessage(channelId, trimmedContent);

    // Clear input
    setContent('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  // Handle blur
  const handleBlur = () => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      stopTyping(channelId);
    }
  };

  const remainingChars = MAX_CONTENT_LENGTH - content.length;
  const showCharCount = remainingChars < 200;

  return (
    <div className={styles.composer}>
      <div className={styles.inputContainer}>
        <textarea
          ref={textareaRef}
          className={styles.input}
          placeholder={`Message #${channelName}`}
          value={content}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          disabled={disabled}
          rows={1}
          aria-label={`Message ${channelName}`}
        />
        <button
          type="button"
          className={styles.sendButton}
          onClick={handleSubmit}
          disabled={!content.trim() || disabled}
          aria-label="Send message"
        >
          <SendIcon />
        </button>
      </div>
      {showCharCount && (
        <div
          className={`${styles.charCount} ${remainingChars < 50 ? styles.charCountWarning : ''}`}
        >
          {remainingChars}
        </div>
      )}
    </div>
  );
}

// Send icon component
function SendIcon() {
  return (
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
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}
