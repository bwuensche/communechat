import { useState, useRef, useCallback, useEffect } from 'react';
import { useDMStore } from '../../stores/dms';
import styles from './DMComposer.module.css';

interface DMComposerProps {
  conversationId: string;
  placeholder?: string;
  disabled?: boolean;
}

const MAX_LENGTH = 2000;
const TYPING_TIMEOUT = 3000;

export function DMComposer({ conversationId, placeholder, disabled }: DMComposerProps) {
  const { sendMessage, startTyping } = useDMStore();
  const [content, setContent] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastTypingRef = useRef<number>(0);

  // Auto-resize textarea
  const adjustHeight = useCallback(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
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
    }
  };

  const handleSend = () => {
    const trimmedContent = content.trim();
    if (trimmedContent && !disabled) {
      sendMessage(conversationId, trimmedContent);
      setContent('');
      if (textareaRef.current) {
        textareaRef.current.style.height = 'auto';
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const remainingChars = MAX_LENGTH - content.length;
  const showCharCount = remainingChars <= 100;

  return (
    <div className={styles.composer}>
      <div className={styles.inputContainer}>
        <textarea
          ref={textareaRef}
          className={styles.input}
          placeholder={placeholder || 'Type a message...'}
          value={content}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          rows={1}
        />
        <div className={styles.actions}>
          {showCharCount && (
            <span
              className={`${styles.charCount} ${remainingChars <= 50 ? styles.charCountWarning : ''}`}
            >
              {remainingChars}
            </span>
          )}
          <button
            className={styles.sendButton}
            onClick={handleSend}
            disabled={!content.trim() || disabled}
            type="button"
            title="Send message"
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path
                d="M3 10L17 3L10 17L9 11L3 10Z"
                fill="currentColor"
              />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
