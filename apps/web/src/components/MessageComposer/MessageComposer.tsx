// MessageComposer component (F004c, F009, F012-messages, F021f, F029)

import { useState, useRef, useCallback, useEffect } from 'react';
import { useMessagesStore } from '../../stores/messages';
import { usePluginsStore, type PluginCommand } from '../../stores/plugins';
import { useBombermanStore } from '../../stores/bomberman';
import { FileUploader, validateFiles, MAX_FILES, ALLOWED_TYPES } from '../FileUploader/FileUploader';
import { EmojiPicker } from '../EmojiPicker';
import { EmojiAutocomplete } from '../EmojiAutocomplete';
import { CommandAutocomplete, CommandInputForm } from '../CommandAutocomplete';
import { convertShortcodes } from '../../lib/emoji-data';
import styles from './MessageComposer.module.css';

// State for emoji autocomplete
interface AutocompleteState {
  isOpen: boolean;
  query: string;
  position: { top: number; left: number };
  selectedIndex: number;
  colonPosition: number; // Position of the : that started the query
}

// State for command autocomplete (F021f)
interface CommandAutocompleteState {
  isOpen: boolean;
  query: string;
  position: { top: number; left: number };
  selectedIndex: number;
}

interface MessageComposerProps {
  channelId: string;
  channelName: string;
  serverId?: string; // Optional for command autocomplete (F021f)
  disabled?: boolean;
}

const MAX_CONTENT_LENGTH = 2000;
const TYPING_DEBOUNCE_MS = 3000;

// Built-in commands (always available, handled client-side) - F029
const BUILTIN_COMMANDS: PluginCommand[] = [
  {
    name: 'bomberman',
    description: 'Start a Bomberman game in this channel',
    options: [],
    pluginId: 'builtin',
    installedPluginId: 'builtin',
  },
];

export function MessageComposer({
  channelId,
  channelName,
  serverId,
  disabled = false,
}: MessageComposerProps) {
  const [content, setContent] = useState('');
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(null);
  // Command autocomplete state (F021f)
  const [commandAutocomplete, setCommandAutocomplete] = useState<CommandAutocompleteState | null>(null);
  const [selectedCommand, setSelectedCommand] = useState<PluginCommand | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const dragCountRef = useRef(0);

  const { sendMessage, sendMessageWithFiles, startTyping, stopTyping } = useMessagesStore();

  // Plugin commands (F021f) + built-in commands (F029)
  const { getCommands, executeCommand, executingCommand } = usePluginsStore();
  const pluginCommands = serverId ? getCommands(serverId) : [];
  const commands = [...BUILTIN_COMMANDS, ...pluginCommands];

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

  // Calculate popup position based on input container
  // Uses fixed positioning to overlay messages instead of pushing them
  const calculateAutocompletePosition = useCallback(() => {
    if (!inputContainerRef.current) {
      return { top: 0, left: 0 };
    }
    const rect = inputContainerRef.current.getBoundingClientRect();
    // Position the bottom of autocomplete at the top of the input
    return {
      top: rect.top,
      left: rect.left,
    };
  }, []);

  // Detect :emoji pattern for autocomplete
  const detectEmojiPattern = useCallback(
    (text: string, cursorPos: number) => {
      // Look backwards from cursor for a colon
      const beforeCursor = text.substring(0, cursorPos);

      // Match :word pattern at the end (after a space, start of line, or other non-word char)
      const match = beforeCursor.match(/(?:^|[\s\n])(:([a-z0-9_+-]*))$/i);

      if (match && match[2] !== undefined) {
        const query = match[2];
        const colonPosition = beforeCursor.lastIndexOf(':');

        // Only show autocomplete if query has at least 2 characters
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

      // Close autocomplete if pattern doesn't match
      setAutocomplete(null);
    },
    [calculateAutocompletePosition]
  );

  // Detect /command pattern for autocomplete (F021f)
  const detectCommandPattern = useCallback(
    (text: string) => {
      // Only detect if commands are available
      if (commands.length === 0) return;

      // Match /command pattern at the start of the message
      const match = text.match(/^\/([a-z0-9_-]*)$/i);

      if (match) {
        const query = match[1] || '';
        setCommandAutocomplete({
          isOpen: true,
          query,
          position: calculateAutocompletePosition(),
          selectedIndex: 0,
        });
        return;
      }

      // Close command autocomplete if pattern doesn't match
      setCommandAutocomplete(null);
    },
    [commands.length, calculateAutocompletePosition]
  );

  // Handle input change
  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const newContent = e.target.value;
    if (newContent.length <= MAX_CONTENT_LENGTH) {
      setContent(newContent);
      adjustTextareaHeight();
      if (newContent.length > 0) {
        handleTypingStart();
      }

      // Check for command autocomplete pattern (F021f)
      // Only if text starts with / and no emoji autocomplete is open
      if (newContent.startsWith('/') && !autocomplete?.isOpen) {
        detectCommandPattern(newContent);
      } else {
        setCommandAutocomplete(null);
        // Check for emoji autocomplete pattern
        const cursorPos = e.target.selectionStart;
        detectEmojiPattern(newContent, cursorPos);
      }
    }
  };

  // Handle key press
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // If autocomplete is open, let it handle navigation keys
    if (autocomplete?.isOpen || commandAutocomplete?.isOpen) {
      if (['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
        // These keys are handled by EmojiAutocomplete or CommandAutocomplete component
        return;
      }
    }

    // Enter to send (without shift)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  // Handle submit
  const handleSubmit = async () => {
    // Convert :shortcodes: to emoji before sending
    const trimmedContent = convertShortcodes(content.trim());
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

  // Handle emoji selection from picker
  const handleEmojiSelect = useCallback((emoji: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      // Fallback: append to end
      setContent((prev) => prev + emoji);
      setShowEmojiPicker(false);
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;

    // Insert emoji at cursor position
    const newContent = content.substring(0, start) + emoji + content.substring(end);
    setContent(newContent);
    setShowEmojiPicker(false);

    // Restore focus and set cursor position after emoji
    requestAnimationFrame(() => {
      textarea.focus();
      const newCursorPos = start + emoji.length;
      textarea.setSelectionRange(newCursorPos, newCursorPos);
      adjustTextareaHeight();
    });
  }, [content, adjustTextareaHeight]);

  // Toggle emoji picker
  const toggleEmojiPicker = useCallback(() => {
    setShowEmojiPicker((prev) => !prev);
  }, []);

  // Close emoji picker
  const closeEmojiPicker = useCallback(() => {
    setShowEmojiPicker(false);
  }, []);

  // Handle emoji selection from autocomplete (replaces :query with emoji)
  const handleAutocompleteSelect = useCallback(
    (emoji: string) => {
      if (!autocomplete) return;

      const textarea = textareaRef.current;
      const colonPos = autocomplete.colonPosition;

      // Replace :query with emoji
      const beforeColon = content.substring(0, colonPos);
      const afterCursor = content.substring(colonPos + autocomplete.query.length + 1); // +1 for the colon
      const newContent = beforeColon + emoji + afterCursor;

      setContent(newContent);
      setAutocomplete(null);

      // Restore focus and set cursor position after emoji
      if (textarea) {
        requestAnimationFrame(() => {
          textarea.focus();
          const newCursorPos = colonPos + emoji.length;
          textarea.setSelectionRange(newCursorPos, newCursorPos);
          adjustTextareaHeight();
        });
      }
    },
    [autocomplete, content, adjustTextareaHeight]
  );

  // Close autocomplete
  const closeAutocomplete = useCallback(() => {
    setAutocomplete(null);
  }, []);

  // Update autocomplete selected index
  const updateAutocompleteIndex = useCallback((index: number) => {
    setAutocomplete((prev) => (prev ? { ...prev, selectedIndex: index } : null));
  }, []);

  // Bomberman store (F029) - must be before handleCommandSelect
  const { createGame } = useBombermanStore();

  // Command autocomplete handlers (F021f)
  const handleCommandSelect = useCallback(async (command: PluginCommand) => {
    setCommandAutocomplete(null);
    setContent('');

    // If command has no options, execute immediately
    if (!command.options || command.options.length === 0) {
      setSelectedCommand(command);

      // Special handling for Bomberman command (F029) - execute immediately
      if (command.name === 'bomberman') {
        await createGame(channelId);
        setSelectedCommand(null);
        textareaRef.current?.focus();
        return;
      }

      // For other no-option commands, execute through normal flow
      if (serverId) {
        const result = await executeCommand(serverId, command.name, {});
        setSelectedCommand(null);
        textareaRef.current?.focus();

        // Check for special actions in result
        if (result?.result && typeof result.result === 'object') {
          const resultData = result.result as { action?: string; channelId?: string };
          if (resultData.action === 'openBombermanGame') {
            const targetChannelId = resultData.channelId || channelId;
            await createGame(targetChannelId);
          }
        }
      }
    } else {
      // Show command input form for options
      setSelectedCommand(command);
    }
  }, [channelId, serverId, createGame, executeCommand]);

  const closeCommandAutocomplete = useCallback(() => {
    setCommandAutocomplete(null);
  }, []);

  const updateCommandAutocompleteIndex = useCallback((index: number) => {
    setCommandAutocomplete((prev) => (prev ? { ...prev, selectedIndex: index } : null));
  }, []);

  // Execute command (F021f, F029)
  const handleCommandExecute = useCallback(
    async (args: Record<string, unknown>) => {
      if (!selectedCommand || !serverId) return;

      // Special handling for Bomberman command (F029)
      if (selectedCommand.name === 'bomberman') {
        // Create game and open modal directly
        await createGame(channelId);
        setSelectedCommand(null);
        textareaRef.current?.focus();
        return;
      }

      const result = await executeCommand(serverId, selectedCommand.name, args);

      // Clear selected command after execution
      setSelectedCommand(null);

      // Focus back on textarea
      textareaRef.current?.focus();

      // Check for special actions in result (F029)
      if (result?.result && typeof result.result === 'object') {
        const resultData = result.result as { action?: string };
        if (resultData.action === 'openBombermanGame') {
          createGame(channelId);
          return;
        }
      }

      // Log result for debugging (could show in UI later)
      if (result) {
        console.log(`Command /${selectedCommand.name} executed:`, result);
      }
    },
    [selectedCommand, serverId, channelId, executeCommand, createGame]
  );

  const cancelCommandInput = useCallback(() => {
    setSelectedCommand(null);
    textareaRef.current?.focus();
  }, []);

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

      <div className={styles.inputContainer} ref={inputContainerRef}>
        {/* Command autocomplete popup (F021f, F030) */}
        {commandAutocomplete?.isOpen && commands.length > 0 && (
          <CommandAutocomplete
            commands={commands}
            query={commandAutocomplete.query}
            position={commandAutocomplete.position}
            selectedIndex={commandAutocomplete.selectedIndex}
            serverId={serverId}
            onSelect={handleCommandSelect}
            onClose={closeCommandAutocomplete}
            onSelectedIndexChange={updateCommandAutocompleteIndex}
          />
        )}
        {/* Command input form for collecting arguments (F021f) */}
        {selectedCommand && (
          <CommandInputForm
            command={selectedCommand}
            onExecute={handleCommandExecute}
            onCancel={cancelCommandInput}
            executing={executingCommand}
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
        <div className={styles.buttonGroup}>
          <div className={styles.emojiPickerWrapper}>
            <button
              ref={emojiButtonRef}
              type="button"
              className={styles.emojiButton}
              onClick={toggleEmojiPicker}
              disabled={disabled || isSending}
              aria-label="Add emoji"
              title="Add emoji (type :emoji: for shortcodes)"
            >
              <EmojiIcon />
            </button>
            {showEmojiPicker && (
              <div className={styles.emojiPickerPopover}>
                <EmojiPicker onSelect={handleEmojiSelect} onClose={closeEmojiPicker} />
              </div>
            )}
          </div>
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

// Emoji icon component
function EmojiIcon() {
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
      <circle cx="12" cy="12" r="10" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2" />
      <line x1="9" y1="9" x2="9.01" y2="9" />
      <line x1="15" y1="9" x2="15.01" y2="9" />
    </svg>
  );
}
