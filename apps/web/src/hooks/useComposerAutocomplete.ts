import { useState, useCallback, type RefObject } from "react";

export interface AutocompleteState {
  isOpen: boolean;
  query: string;
  position: { top: number; left: number };
  selectedIndex: number;
  colonPosition: number;
}

export interface MentionAutocompleteState {
  isOpen: boolean;
  query: string;
  position: { top: number; left: number };
  selectedIndex: number;
  atPosition: number;
}

interface UseComposerAutocompleteOptions {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  content: string;
  setContent: (value: string) => void;
  calculatePosition: () => { top: number; left: number };
  mentionEnabled: boolean;
  onTextInserted?: () => void;
}

export function useComposerAutocomplete({
  textareaRef,
  content,
  setContent,
  calculatePosition,
  mentionEnabled,
  onTextInserted,
}: UseComposerAutocompleteOptions) {
  const [emojiState, setEmojiState] = useState<AutocompleteState | null>(null);
  const [mentionState, setMentionState] =
    useState<MentionAutocompleteState | null>(null);

  const detectEmojiPattern = useCallback(
    (text: string, cursorPos: number) => {
      const beforeCursor = text.substring(0, cursorPos);
      const match = beforeCursor.match(/(?:^|[\s\n])(:([a-z0-9_+-]*))$/i);

      if (match && match[2] !== undefined) {
        const query = match[2];
        const colonPosition = beforeCursor.lastIndexOf(":");

        if (query.length >= 2) {
          setEmojiState({
            isOpen: true,
            query,
            position: calculatePosition(),
            selectedIndex: 0,
            colonPosition,
          });
          return;
        }
      }
      setEmojiState(null);
    },
    [calculatePosition],
  );

  const detectMentionPattern = useCallback(
    (text: string, cursorPos: number) => {
      if (!mentionEnabled) return;

      const beforeCursor = text.substring(0, cursorPos);
      const match = beforeCursor.match(/(?:^|[\s\n])@([a-zA-Z0-9_]{0,32})$/);

      if (match && match[1] !== undefined) {
        const query = match[1];
        const atPosition = beforeCursor.lastIndexOf("@");

        setMentionState({
          isOpen: true,
          query,
          position: calculatePosition(),
          selectedIndex: 0,
          atPosition,
        });
        return;
      }

      setMentionState(null);
    },
    [mentionEnabled, calculatePosition],
  );

  const detectPatterns = useCallback(
    (text: string, cursorPos: number) => {
      // Mutual exclusion: only detect one at a time
      if (!emojiState?.isOpen) {
        detectMentionPattern(text, cursorPos);
      } else {
        setMentionState(null);
      }

      if (!mentionState?.isOpen) {
        detectEmojiPattern(text, cursorPos);
      }
    },
    [
      emojiState?.isOpen,
      mentionState?.isOpen,
      detectEmojiPattern,
      detectMentionPattern,
    ],
  );

  const replaceTextAtCursor = useCallback(
    (startPos: number, lengthToReplace: number, replacement: string) => {
      const before = content.substring(0, startPos);
      const after = content.substring(startPos + lengthToReplace);
      const newContent = before + replacement + after;
      setContent(newContent);

      const textarea = textareaRef.current;
      if (textarea) {
        requestAnimationFrame(() => {
          textarea.focus();
          const newCursorPos = startPos + replacement.length;
          textarea.setSelectionRange(newCursorPos, newCursorPos);
          onTextInserted?.();
        });
      }
    },
    [content, setContent, textareaRef, onTextInserted],
  );

  const handleEmojiSelect = useCallback(
    (emoji: string) => {
      if (!emojiState) return;
      const colonPos = emojiState.colonPosition;
      const lengthToReplace = emojiState.query.length + 1; // +1 for the colon
      replaceTextAtCursor(colonPos, lengthToReplace, emoji);
      setEmojiState(null);
    },
    [emojiState, replaceTextAtCursor],
  );

  const handleMentionSelect = useCallback(
    (username: string) => {
      if (!mentionState) return;
      const atPos = mentionState.atPosition;
      const lengthToReplace = mentionState.query.length + 1; // +1 for the @
      replaceTextAtCursor(atPos, lengthToReplace, `@${username} `);
      setMentionState(null);
    },
    [mentionState, replaceTextAtCursor],
  );

  const closeEmoji = useCallback(() => setEmojiState(null), []);
  const closeMention = useCallback(() => setMentionState(null), []);

  const updateEmojiIndex = useCallback((index: number) => {
    setEmojiState((prev) => (prev ? { ...prev, selectedIndex: index } : null));
  }, []);

  const updateMentionIndex = useCallback((index: number) => {
    setMentionState((prev) =>
      prev ? { ...prev, selectedIndex: index } : null,
    );
  }, []);

  const isAnyOpen = !!(emojiState?.isOpen || mentionState?.isOpen);

  const closeAll = useCallback(() => {
    setEmojiState(null);
    setMentionState(null);
  }, []);

  return {
    emoji: {
      state: emojiState,
      handleSelect: handleEmojiSelect,
      close: closeEmoji,
      updateIndex: updateEmojiIndex,
    },
    mention: {
      state: mentionState,
      handleSelect: handleMentionSelect,
      close: closeMention,
      updateIndex: updateMentionIndex,
    },
    detectPatterns,
    isAnyOpen,
    closeAll,
  };
}
