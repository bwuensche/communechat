// MessageComposer component (F004c, F009, F012-messages, F021f, F029, F032)

import { useState, useRef, useCallback, useEffect } from "react";
import { useMessagesStore } from "../../stores/messages";
import { usePluginsStore, type PluginCommand } from "../../stores/plugins";
import { useBombermanStore } from "../../stores/bomberman";
import { useSettlersStore } from "../../stores/settlers";
import { useVisualEffectsStore } from "../../stores/visualEffects";
import {
  FileUploader,
  validateFiles,
  MAX_FILES,
} from "../FileUploader/FileUploader";
import { EmojiPicker } from "../EmojiPicker";
import { EmojiAutocomplete } from "../EmojiAutocomplete";
import { MentionAutocomplete } from "../MentionAutocomplete";
import { CommandAutocomplete, CommandInputForm } from "../CommandAutocomplete";
import { convertShortcodes } from "../../lib/emoji-data";
import {
  rollDice,
  formatDiceRoll,
  flipCoin,
  formatCoinFlip,
  shake8Ball,
  format8Ball,
  pickRandom,
  formatPick,
  formatHug,
  formatShoutout,
  createCountdown,
  formatCountdown,
  formatCountdownComplete,
} from "../../lib/slash-commands";
import styles from "./MessageComposer.module.css";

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

// State for mention autocomplete (F036)
interface MentionAutocompleteState {
  isOpen: boolean;
  query: string;
  position: { top: number; left: number };
  selectedIndex: number;
  atPosition: number; // Position of the @ that started the query
}

interface MessageComposerProps {
  channelId: string;
  channelName: string;
  serverId?: string; // Optional for command autocomplete (F021f)
  disabled?: boolean;
}

const MAX_CONTENT_LENGTH = 2000;
const TYPING_DEBOUNCE_MS = 3000;

// Built-in commands (always available, handled client-side) - F029, F032
const BUILTIN_COMMANDS: PluginCommand[] = [
  {
    name: "bomberman",
    description: "Start a Bomberman game in this channel",
    options: [],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  {
    name: "settlers",
    description: "Start a Settlers of Mars game in this channel",
    options: [],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  // F032: Slash Commands Pack
  {
    name: "coinflip",
    description: "Flip a coin - heads or tails",
    options: [],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  {
    name: "roll",
    description: "Roll dice (e.g., 2d20+5)",
    options: [
      {
        name: "dice",
        description: "Dice notation like 1d6, 2d20, or 3d6+5",
        type: "string",
        required: false,
      },
    ],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  {
    name: "pick",
    description: "Randomly pick from a list of options",
    options: [
      {
        name: "options",
        description: "Options separated by commas or spaces",
        type: "string",
        required: true,
      },
    ],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  {
    name: "8ball",
    description: "Ask the Magic 8-Ball a question",
    options: [
      {
        name: "question",
        description: "Your question for the Magic 8-Ball",
        type: "string",
        required: true,
      },
    ],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  {
    name: "hug",
    description: "Send a virtual hug to someone with hearts",
    options: [
      {
        name: "user",
        description: "The person to hug",
        type: "user",
        required: true,
      },
    ],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  {
    name: "shoutout",
    description: "Give someone public recognition",
    options: [
      {
        name: "user",
        description: "The person to shoutout",
        type: "user",
        required: true,
      },
      {
        name: "reason",
        description: "Why they deserve recognition",
        type: "string",
        required: false,
      },
    ],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
  {
    name: "countdown",
    description: "Start a countdown timer",
    options: [
      {
        name: "name",
        description: "Name for the countdown",
        type: "string",
        required: true,
      },
      {
        name: "duration",
        description: "Duration in seconds (max 3600)",
        type: "number",
        required: true,
      },
    ],
    pluginId: "builtin",
    installedPluginId: "builtin",
  },
];

export function MessageComposer({
  channelId,
  channelName,
  serverId,
  disabled = false,
}: MessageComposerProps) {
  const [content, setContent] = useState("");
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [autocomplete, setAutocomplete] = useState<AutocompleteState | null>(
    null,
  );
  // Command autocomplete state (F021f)
  const [commandAutocomplete, setCommandAutocomplete] =
    useState<CommandAutocompleteState | null>(null);
  const [selectedCommand, setSelectedCommand] = useState<PluginCommand | null>(
    null,
  );
  // Mention autocomplete state (F036)
  const [mentionAutocomplete, setMentionAutocomplete] =
    useState<MentionAutocompleteState | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const inputContainerRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const dragCountRef = useRef(0);
  // Track countdown timeout IDs for cleanup on unmount (F032 memory leak fix)
  const countdownTimeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(
    new Set(),
  );

  const { sendMessage, sendMessageWithFiles, startTyping, stopTyping } =
    useMessagesStore();

  // Plugin commands (F021f) + built-in commands (F029)
  const {
    getCommands,
    executeCommand,
    executingCommand,
    toggleSidebarPanel,
    openModalPanel,
    getPanels,
  } = usePluginsStore();
  const pluginCommands = serverId ? getCommands(serverId) : [];
  const commands = [...BUILTIN_COMMANDS, ...pluginCommands];

  // Auto-resize textarea
  const adjustTextareaHeight = useCallback(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = "auto";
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

  // Clear countdown timeouts on unmount (F032 memory leak fix)
  useEffect(() => {
    return () => {
      countdownTimeoutsRef.current.forEach((timeoutId) => {
        clearTimeout(timeoutId);
      });
      countdownTimeoutsRef.current.clear();
    };
  }, []);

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
        const colonPosition = beforeCursor.lastIndexOf(":");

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
    [calculateAutocompletePosition],
  );

  // Detect /command pattern for autocomplete (F021f)
  const detectCommandPattern = useCallback(
    (text: string) => {
      // Only detect if commands are available
      if (commands.length === 0) return;

      // Match /command pattern at the start of the message
      const match = text.match(/^\/([a-z0-9_-]*)$/i);

      if (match) {
        const query = match[1] || "";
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
    [commands.length, calculateAutocompletePosition],
  );

  // Detect @mention pattern for autocomplete (F036)
  const detectMentionPattern = useCallback(
    (text: string, cursorPos: number) => {
      // Only detect if we have a serverId
      if (!serverId) return;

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
    [serverId, calculateAutocompletePosition],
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

      const cursorPos = e.target.selectionStart;

      // Check for command autocomplete pattern (F021f)
      // Only if text starts with / and no other autocomplete is open
      if (
        newContent.startsWith("/") &&
        !autocomplete?.isOpen &&
        !mentionAutocomplete?.isOpen
      ) {
        detectCommandPattern(newContent);
        setMentionAutocomplete(null);
      } else {
        setCommandAutocomplete(null);

        // Check for @mention autocomplete pattern (F036)
        // Only if no emoji autocomplete is open
        if (!autocomplete?.isOpen) {
          detectMentionPattern(newContent, cursorPos);
        } else {
          setMentionAutocomplete(null);
        }

        // Check for emoji autocomplete pattern
        // Only if no mention autocomplete is open
        if (!mentionAutocomplete?.isOpen) {
          detectEmojiPattern(newContent, cursorPos);
        }
      }
    }
  };

  // Handle key press
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // If autocomplete is open, let it handle navigation keys
    if (
      autocomplete?.isOpen ||
      commandAutocomplete?.isOpen ||
      mentionAutocomplete?.isOpen
    ) {
      if (["ArrowUp", "ArrowDown", "Enter", "Tab", "Escape"].includes(e.key)) {
        // These keys are handled by the autocomplete components
        return;
      }
    }

    // Enter to send (without shift)
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  // Handle submit
  const handleSubmit = async () => {
    // Convert :shortcodes: to emoji before sending
    const trimmedContent = convertShortcodes(content.trim());
    if ((!trimmedContent && stagedFiles.length === 0) || disabled || isSending)
      return;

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
        await sendMessageWithFiles(
          channelId,
          trimmedContent || "",
          stagedFiles,
        );
      } finally {
        setIsSending(false);
      }
    } else {
      sendMessage(channelId, trimmedContent);
    }

    // Clear input and files
    setContent("");
    setStagedFiles([]);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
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
  const handleEmojiSelect = useCallback(
    (emoji: string) => {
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
      const newContent =
        content.substring(0, start) + emoji + content.substring(end);
      setContent(newContent);
      setShowEmojiPicker(false);

      // Restore focus and set cursor position after emoji
      requestAnimationFrame(() => {
        textarea.focus();
        const newCursorPos = start + emoji.length;
        textarea.setSelectionRange(newCursorPos, newCursorPos);
        adjustTextareaHeight();
      });
    },
    [content, adjustTextareaHeight],
  );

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
      const afterCursor = content.substring(
        colonPos + autocomplete.query.length + 1,
      ); // +1 for the colon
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
    [autocomplete, content, adjustTextareaHeight],
  );

  // Close autocomplete
  const closeAutocomplete = useCallback(() => {
    setAutocomplete(null);
  }, []);

  // Update autocomplete selected index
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
          adjustTextareaHeight();
        });
      }
    },
    [mentionAutocomplete, content, adjustTextareaHeight],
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

  // Bomberman store (F029) - must be before handleCommandSelect
  const { createGame, openJoinDialog } = useBombermanStore();

  // Settlers store - must be before handleCommandSelect
  const { openJoinDialog: openSettlersJoinDialog } = useSettlersStore();

  // Visual effects store (F032)
  const { triggerEffect } = useVisualEffectsStore();

  // Helper to check if command is built-in (F032)
  const isBuiltinCommand = useCallback((commandName: string) => {
    return BUILTIN_COMMANDS.some((cmd) => cmd.name === commandName);
  }, []);

  // Helper to get current user
  const getCurrentUser = useCallback(() => {
    return JSON.parse(localStorage.getItem("user") || "{}");
  }, []);

  // Command autocomplete handlers (F021f)
  const handleCommandSelect = useCallback(
    async (command: PluginCommand) => {
      setCommandAutocomplete(null);
      setContent("");

      // If command has no options, execute immediately
      if (!command.options || command.options.length === 0) {
        setSelectedCommand(command);

        // Special handling for Bomberman command (F029) - open join dialog
        if (command.name === "bomberman") {
          openJoinDialog(channelId);
          setSelectedCommand(null);
          textareaRef.current?.focus();
          return;
        }

        // Special handling for Settlers command - open join dialog
        if (command.name === "settlers") {
          openSettlersJoinDialog(channelId);
          setSelectedCommand(null);
          textareaRef.current?.focus();
          return;
        }

        // F032: Handle coinflip (no options)
        if (command.name === "coinflip") {
          const user = getCurrentUser();
          const result = flipCoin();
          const message = formatCoinFlip(result, user.username || "Someone");
          sendMessage(channelId, message);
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
          if (result?.result && typeof result.result === "object") {
            const resultData = result.result as {
              action?: string;
              channelId?: string;
              panel?: string;
            };
            if (resultData.action === "openBombermanGame") {
              const targetChannelId = resultData.channelId || channelId;
              await createGame(targetChannelId);
            }
            // Handle panel response from command execution
            if (
              resultData.panel &&
              typeof resultData.panel === "string" &&
              serverId
            ) {
              const panels = getPanels(serverId);
              const targetPanel = panels.find((p) => p.id === resultData.panel);
              if (targetPanel) {
                if (targetPanel.position === "modal") {
                  openModalPanel(targetPanel.id);
                } else if (targetPanel.position === "sidebar") {
                  toggleSidebarPanel(targetPanel.id);
                }
              }
            }
          }
        }
      } else {
        // Show command input form for options
        setSelectedCommand(command);
      }
    },
    [
      channelId,
      serverId,
      createGame,
      openJoinDialog,
      openSettlersJoinDialog,
      executeCommand,
      getCurrentUser,
      sendMessage,
      getPanels,
      openModalPanel,
      toggleSidebarPanel,
    ],
  );

  const closeCommandAutocomplete = useCallback(() => {
    setCommandAutocomplete(null);
  }, []);

  const updateCommandAutocompleteIndex = useCallback((index: number) => {
    setCommandAutocomplete((prev) =>
      prev ? { ...prev, selectedIndex: index } : null,
    );
  }, []);

  // Execute command (F021f, F029, F032)
  const handleCommandExecute = useCallback(
    async (args: Record<string, unknown>) => {
      if (!selectedCommand) return;

      const user = getCurrentUser();
      const username = user.username || "Someone";

      // Special handling for Bomberman command (F029)
      if (selectedCommand.name === "bomberman") {
        await createGame(channelId);
        setSelectedCommand(null);
        textareaRef.current?.focus();
        return;
      }

      // F032: Handle built-in commands with options
      if (isBuiltinCommand(selectedCommand.name)) {
        try {
          let message: string;

          switch (selectedCommand.name) {
            case "roll": {
              const diceNotation = (args.dice as string) || "1d6";
              const result = rollDice(diceNotation);
              message = formatDiceRoll(result, username);
              break;
            }

            case "pick": {
              const options = args.options as string;
              if (!options) {
                sendMessage(
                  channelId,
                  `❌ **/pick** requires options. Usage: \`/pick option1, option2, option3\``,
                );
                setSelectedCommand(null);
                textareaRef.current?.focus();
                return;
              }
              const choice = pickRandom(options);
              message = formatPick(choice, options, username);
              break;
            }

            case "8ball": {
              const question = args.question as string;
              if (!question) {
                sendMessage(
                  channelId,
                  `❌ **/8ball** requires a question. Usage: \`/8ball Will it rain tomorrow?\``,
                );
                setSelectedCommand(null);
                textareaRef.current?.focus();
                return;
              }
              const answer = shake8Ball();
              message = format8Ball(question, answer, username);
              break;
            }

            case "hug": {
              const recipientUsername = args.user as string;
              if (!recipientUsername) {
                sendMessage(
                  channelId,
                  `❌ **/hug** requires a user. Usage: \`/hug @username\``,
                );
                setSelectedCommand(null);
                textareaRef.current?.focus();
                return;
              }
              message = formatHug(username, recipientUsername);
              // Trigger hearts visual effect (F028)
              if (serverId) {
                triggerEffect("hearts", channelId, serverId);
              }
              break;
            }

            case "shoutout": {
              const recipientUsername = args.user as string;
              const reason = args.reason as string | undefined;
              if (!recipientUsername) {
                sendMessage(
                  channelId,
                  `❌ **/shoutout** requires a user. Usage: \`/shoutout @username [reason]\``,
                );
                setSelectedCommand(null);
                textareaRef.current?.focus();
                return;
              }
              message = formatShoutout(username, recipientUsername, reason);
              break;
            }

            case "countdown": {
              const name = args.name as string;
              const duration = args.duration as number;
              if (!name || !duration) {
                sendMessage(
                  channelId,
                  `❌ **/countdown** requires a name and duration. Usage: \`/countdown name 60\``,
                );
                setSelectedCommand(null);
                textareaRef.current?.focus();
                return;
              }
              const countdownState = createCountdown(name, duration);
              message = formatCountdown(countdownState, username);

              // Schedule the completion message with cleanup tracking
              const timeoutId = setTimeout(() => {
                countdownTimeoutsRef.current.delete(timeoutId);
                const completeMessage = formatCountdownComplete(name);
                sendMessage(channelId, completeMessage);
              }, duration * 1000);
              countdownTimeoutsRef.current.add(timeoutId);
              break;
            }

            default:
              sendMessage(
                channelId,
                `❌ Unknown command: **/${selectedCommand.name}**`,
              );
              setSelectedCommand(null);
              textareaRef.current?.focus();
              return;
          }

          sendMessage(channelId, message);
          setSelectedCommand(null);
          textareaRef.current?.focus();
          return;
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : "Command failed";
          console.error("Built-in command error:", errorMessage);
          // Post error message to channel
          sendMessage(channelId, `❌ Command error: ${errorMessage}`);
          setSelectedCommand(null);
          textareaRef.current?.focus();
          return;
        }
      }

      // Non-builtin commands require serverId
      if (!serverId) return;

      const result = await executeCommand(serverId, selectedCommand.name, args);

      // Clear selected command after execution
      setSelectedCommand(null);

      // Focus back on textarea
      textareaRef.current?.focus();

      // Check for special actions in result (F029)
      if (result?.result && typeof result.result === "object") {
        const resultData = result.result as { action?: string; panel?: string };
        if (resultData.action === "openBombermanGame") {
          createGame(channelId);
          return;
        }
        // Handle panel response from command execution
        if (
          resultData.panel &&
          typeof resultData.panel === "string" &&
          serverId
        ) {
          const panels = getPanels(serverId);
          const targetPanel = panels.find((p) => p.id === resultData.panel);
          if (targetPanel) {
            if (targetPanel.position === "modal") {
              openModalPanel(targetPanel.id);
            } else if (targetPanel.position === "sidebar") {
              toggleSidebarPanel(targetPanel.id);
            }
          }
        }
      }

      // Log result for debugging (could show in UI later)
      if (result) {
        console.log(`Command /${selectedCommand.name} executed:`, result);
      }
    },
    [
      selectedCommand,
      serverId,
      channelId,
      executeCommand,
      createGame,
      getCurrentUser,
      isBuiltinCommand,
      sendMessage,
      triggerEffect,
      getPanels,
      openModalPanel,
      toggleSidebarPanel,
    ],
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
  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      const items = e.clipboardData.items;
      const imageFiles: File[] = [];

      for (const item of items) {
        if (item.type.startsWith("image/")) {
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
    },
    [handleFilesSelected],
  );

  // Drag and drop handlers
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCountRef.current++;
    if (e.dataTransfer.types.includes("Files")) {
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

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragCountRef.current = 0;
      setIsDragging(false);

      const files = Array.from(e.dataTransfer.files);
      const { valid } = validateFiles(files);
      if (valid.length > 0) {
        handleFilesSelected(valid);
      }
    },
    [handleFilesSelected],
  );

  const remainingChars = MAX_CONTENT_LENGTH - content.length;
  const showCharCount = remainingChars < 200;
  const canSend =
    (content.trim() || stagedFiles.length > 0) && !disabled && !isSending;

  return (
    <div
      className={`${styles.composer} ${isDragging ? styles.dragging : ""}`}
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
        {/* Command autocomplete popup (F021f, F030, F036) */}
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
        {/* Mention autocomplete popup (F036) */}
        {mentionAutocomplete?.isOpen && serverId && (
          <MentionAutocomplete
            query={mentionAutocomplete.query}
            position={mentionAutocomplete.position}
            selectedIndex={mentionAutocomplete.selectedIndex}
            serverId={serverId}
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
                <EmojiPicker
                  onSelect={handleEmojiSelect}
                  onClose={closeEmojiPicker}
                />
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
          className={`${styles.charCount} ${remainingChars < 50 ? styles.charCountWarning : ""}`}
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
      style={{ animation: "spin 1s linear infinite" }}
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
