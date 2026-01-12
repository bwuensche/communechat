// MessageComposer component (F004c, F009)

import { useState, useRef, useCallback, useEffect } from 'react';
import { useMessagesStore } from '../../stores/messages';
import { FileUploader, validateFiles, MAX_FILES, ALLOWED_TYPES } from '../FileUploader/FileUploader';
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
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const dragCountRef = useRef(0);

  const { sendMessage, sendMessageWithFiles, startTyping, stopTyping } = useMessagesStore();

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
  const handleSubmit = async () => {
    const trimmedContent = content.trim();
    if ((!trimmedContent && stagedFiles.length === 0) || disabled || isSending) return;

    // Stop typing indicator
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      stopTyping(channelId);
    }

    // Send message with or without files
    if (stagedFiles.length > 0) {
      setIsSending(true);
      try {
        await sendMessageWithFiles(channelId, trimmedContent || '', stagedFiles);
      } finally {
        setIsSending(false);
      }
    } else {
      sendMessage(channelId, trimmedContent);
    }

    // Clear input and files
    setContent('');
    setStagedFiles([]);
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

  // File handling (F009)
  const handleFilesSelected = useCallback((files: File[]) => {
    setStagedFiles((prev) => [...prev, ...files].slice(0, MAX_FILES));
  }, []);

  const handleRemoveFile = useCallback((index: number) => {
    setStagedFiles((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // Handle paste for images
  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const items = e.clipboardData.items;
    const imageFiles: File[] = [];

    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          imageFiles.push(file);
        }
      }
    }

    if (imageFiles.length > 0) {
      const { valid } = validateFiles(imageFiles);
      if (valid.length > 0) {
        handleFilesSelected(valid);
      }
    }
  }, [handleFilesSelected]);

  // Drag and drop handlers
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCountRef.current++;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCountRef.current--;
    if (dragCountRef.current === 0) {
      setIsDragging(false);
    }
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCountRef.current = 0;
    setIsDragging(false);

    const files = Array.from(e.dataTransfer.files);
    const { valid } = validateFiles(files);
    if (valid.length > 0) {
      handleFilesSelected(valid);
    }
  }, [handleFilesSelected]);

  const remainingChars = MAX_CONTENT_LENGTH - content.length;
  const showCharCount = remainingChars < 200;
  const canSend = (content.trim() || stagedFiles.length > 0) && !disabled && !isSending;

  return (
    <div
      className={`${styles.composer} ${isDragging ? styles.dragging : ''}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {/* File uploader with staged files */}
      <FileUploader
        onFilesSelected={handleFilesSelected}
        stagedFiles={stagedFiles}
        onRemoveFile={handleRemoveFile}
        disabled={disabled || isSending}
      />

      <div className={styles.inputContainer}>
        <textarea
          ref={textareaRef}
          className={styles.input}
          placeholder={`Message #${channelName}`}
          value={content}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          onPaste={handlePaste}
          disabled={disabled || isSending}
          rows={1}
          aria-label={`Message ${channelName}`}
        />
        <button
          type="button"
          className={styles.sendButton}
          onClick={handleSubmit}
          disabled={!canSend}
          aria-label="Send message"
        >
          {isSending ? <LoadingIcon /> : <SendIcon />}
        </button>
      </div>
      {showCharCount && (
        <div
          className={`${styles.charCount} ${remainingChars < 50 ? styles.charCountWarning : ''}`}
        >
          {remainingChars}
        </div>
      )}
      {isDragging && (
        <div className={styles.dropOverlay}>
          <span>Drop files to upload</span>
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

// Loading icon component
function LoadingIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      style={{ animation: 'spin 1s linear infinite' }}
    >
      <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
      <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
    </svg>
  );
}
