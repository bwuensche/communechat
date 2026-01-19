// CommandAutocomplete component (F021f + F030)
// Auto-suggest popup for /command in message composer
// Enhanced with fuzzy search, recent commands, and preview panel

import { useEffect, useRef, useCallback, useState, useMemo } from "react";
import { type PluginCommand } from "../../stores/plugins";
import {
  useRecentCommandsStore,
  resolveRecentCommands,
} from "../../stores/recentCommands";
import {
  fuzzySearchCommands,
  highlightMatches,
} from "../../lib/command-search";
import { CommandPreviewPanel } from "./CommandPreviewPanel";
import styles from "./CommandAutocomplete.module.css";

const MAX_RESULTS = 8;
const MAX_RECENT = 3;

interface CommandAutocompleteProps {
  /** Available commands to search */
  commands: PluginCommand[];
  /** The search query (text after the slash) */
  query: string;
  /** Position for the popup */
  position: { top: number; left: number };
  /** Currently selected index */
  selectedIndex: number;
  /** Server ID for recent commands tracking */
  serverId?: string;
  /** Called when a command is selected (Enter key or Tab on commands with options) */
  onSelect: (command: PluginCommand) => void;
  /** Called when Tab is pressed on a command without options (quick insert) */
  onQuickInsert?: (commandName: string) => void;
  /** Called when the popup should close */
  onClose: () => void;
  /** Called to update the selected index */
  onSelectedIndexChange: (index: number) => void;
}

interface CommandItem {
  command: PluginCommand;
  matchedChars: number[];
  isRecent: boolean;
}

export function CommandAutocomplete({
  commands,
  query,
  position,
  selectedIndex,
  serverId,
  onSelect,
  onQuickInsert,
  onClose,
  onSelectedIndexChange,
}: CommandAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { getRecentCommands, trackCommandUsage } = useRecentCommandsStore();

  // Get recent commands for this server
  const recentCommands = useMemo(() => {
    if (!serverId) return [];
    return resolveRecentCommands(getRecentCommands(serverId), commands);
  }, [serverId, getRecentCommands, commands]);

  // Perform fuzzy search
  const fuzzyResults = useMemo(
    () => fuzzySearchCommands(commands, query, { limit: MAX_RESULTS }),
    [commands, query],
  );

  // Build combined results: recent commands first (that match query), then fuzzy results
  const { recentItems, allItems } = useMemo(() => {
    const queryLower = query.toLowerCase();

    // Filter recent commands that match the query
    const matchingRecent = recentCommands
      .filter((cmd) => {
        if (!query) return true;
        return (
          cmd.name.toLowerCase().includes(queryLower) ||
          cmd.description.toLowerCase().includes(queryLower)
        );
      })
      .slice(0, MAX_RECENT);

    // Convert to CommandItem format
    const recentItems: CommandItem[] = matchingRecent.map((cmd) => ({
      command: cmd,
      matchedChars: query
        ? fuzzySearchCommands([cmd], query)[0]?.matchedChars || []
        : [],
      isRecent: true,
    }));

    // Get fuzzy results excluding recent commands
    const recentNames = new Set(
      matchingRecent.map((c) => `${c.pluginId}:${c.name}`),
    );
    const remainingFuzzy = fuzzyResults.filter(
      (match) =>
        !recentNames.has(`${match.command.pluginId}:${match.command.name}`),
    );

    // Convert fuzzy results to CommandItem format
    const fuzzyItems: CommandItem[] = remainingFuzzy
      .slice(0, MAX_RESULTS - recentItems.length)
      .map((match) => ({
        command: match.command,
        matchedChars: match.matchedChars,
        isRecent: false,
      }));

    return {
      recentItems,
      allItems: [...recentItems, ...fuzzyItems],
    };
  }, [recentCommands, fuzzyResults, query]);

  // Track which command is selected for preview
  const selectedCommand = allItems[selectedIndex]?.command || null;

  // Handle command selection with tracking
  const handleSelect = useCallback(
    (command: PluginCommand) => {
      if (serverId) {
        trackCommandUsage(serverId, command);
      }
      onSelect(command);
    },
    [serverId, trackCommandUsage, onSelect],
  );

  // Handle click outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        onClose();
      }
    };

    // Delay adding listener to avoid immediate close
    const timeoutId = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
    }, 50);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [onClose]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          onSelectedIndexChange(
            Math.min(selectedIndex + 1, allItems.length - 1),
          );
          break;
        case "ArrowUp":
          event.preventDefault();
          onSelectedIndexChange(Math.max(selectedIndex - 1, 0));
          break;
        case "Tab": {
          // Tab behavior differs based on command options (F036)
          const selected = allItems[selectedIndex];
          if (allItems.length > 0 && selectedIndex >= 0 && selected) {
            event.preventDefault();
            const hasOptions =
              selected.command.options && selected.command.options.length > 0;

            if (!hasOptions && onQuickInsert) {
              // Tab on command without options: quick insert command name
              if (serverId) {
                trackCommandUsage(serverId, selected.command);
              }
              onQuickInsert(selected.command.name);
            } else {
              // Tab on command with options: open input form
              handleSelect(selected.command);
            }
          }
          break;
        }
        case "Enter": {
          // Enter always opens full workflow
          const selected = allItems[selectedIndex];
          if (allItems.length > 0 && selectedIndex >= 0 && selected) {
            event.preventDefault();
            handleSelect(selected.command);
          }
          break;
        }
        case "Escape":
          event.preventDefault();
          onClose();
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    allItems,
    selectedIndex,
    onClose,
    onSelectedIndexChange,
    onQuickInsert,
    serverId,
    trackCommandUsage,
    handleSelect,
  ]);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedIndex >= 0 && containerRef.current) {
      const items = containerRef.current.querySelectorAll(
        "[data-command-item]",
      );
      items[selectedIndex]?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
    }
  }, [selectedIndex]);

  const handleItemClick = useCallback(
    (command: PluginCommand) => {
      handleSelect(command);
    },
    [handleSelect],
  );

  const handleItemHover = useCallback(
    (index: number) => {
      onSelectedIndexChange(index);
    },
    [onSelectedIndexChange],
  );

  // Don't render if no commands available
  if (commands.length === 0) {
    return null;
  }

  // Don't render if no results match
  if (allItems.length === 0 && query.length > 0) {
    return (
      <div
        ref={containerRef}
        className={styles.autocompleteContainer}
        style={{ position: "fixed", top: position.top, left: position.left }}
      >
        <div className={styles.autocomplete}>
          <div className={styles.noResults}>
            No commands matching "/{query}"
          </div>
        </div>
      </div>
    );
  }

  // Render command name with fuzzy match highlighting
  const renderCommandName = (item: CommandItem) => {
    const segments = highlightMatches(item.command.name, item.matchedChars);
    return (
      <span className={styles.commandName}>
        /
        {segments.map((segment, i) =>
          segment.isMatch ? (
            <span key={i} className={styles.matchHighlight}>
              {segment.text}
            </span>
          ) : (
            segment.text
          ),
        )}
      </span>
    );
  };

  // Calculate the index offset for "All Commands" section
  const allCommandsStartIndex = recentItems.length;

  // Generate unique ID for option at given index (for aria-activedescendant)
  const getOptionId = (index: number) => `command-option-${index}`;

  // Get the ID of the currently selected option
  const activeDescendantId =
    allItems.length > 0 && selectedIndex >= 0
      ? getOptionId(selectedIndex)
      : undefined;

  return (
    <div
      ref={containerRef}
      className={styles.autocompleteContainer}
      style={{ position: "fixed", top: position.top, left: position.left }}
    >
      <div
        className={styles.autocomplete}
        role="listbox"
        aria-label="Command suggestions"
        aria-activedescendant={activeDescendantId}
      >
        <div className={styles.header}>
          <span className={styles.headerIcon}>⌘</span>
          <span className={styles.headerText}>Commands</span>
        </div>

        {/* Recent Commands Section */}
        {recentItems.length > 0 && (
          <div className={styles.recentSection}>
            <div className={styles.sectionHeader}>
              <span className={styles.sectionIcon}>⏱</span>
              Recent
            </div>
            {recentItems.map((item, index) => (
              <button
                key={`recent-${item.command.pluginId}-${item.command.name}`}
                id={getOptionId(index)}
                type="button"
                data-command-item
                className={`${styles.option} ${index === selectedIndex ? styles.selected : ""}`}
                onClick={() => handleItemClick(item.command)}
                onMouseEnter={() => handleItemHover(index)}
                role="option"
                aria-selected={index === selectedIndex}
              >
                <div className={styles.commandInfo}>
                  {renderCommandName(item)}
                  <span className={styles.commandDescription}>
                    {item.command.description}
                  </span>
                </div>
                {item.command.options && item.command.options.length > 0 && (
                  <span className={styles.optionsBadge}>
                    {item.command.options.length} option
                    {item.command.options.length !== 1 ? "s" : ""}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* All Commands Section */}
        {allItems.slice(allCommandsStartIndex).length > 0 && (
          <>
            {recentItems.length > 0 && (
              <div className={styles.sectionHeader}>All Commands</div>
            )}
            {allItems
              .slice(allCommandsStartIndex)
              .map((item, indexInSection) => {
                const globalIndex = allCommandsStartIndex + indexInSection;
                return (
                  <button
                    key={`all-${item.command.pluginId}-${item.command.name}`}
                    id={getOptionId(globalIndex)}
                    type="button"
                    data-command-item
                    className={`${styles.option} ${globalIndex === selectedIndex ? styles.selected : ""}`}
                    onClick={() => handleItemClick(item.command)}
                    onMouseEnter={() => handleItemHover(globalIndex)}
                    role="option"
                    aria-selected={globalIndex === selectedIndex}
                  >
                    <div className={styles.commandInfo}>
                      {renderCommandName(item)}
                      <span className={styles.commandDescription}>
                        {item.command.description}
                      </span>
                    </div>
                    {item.command.options &&
                      item.command.options.length > 0 && (
                        <span className={styles.optionsBadge}>
                          {item.command.options.length} option
                          {item.command.options.length !== 1 ? "s" : ""}
                        </span>
                      )}
                  </button>
                );
              })}
          </>
        )}
      </div>

      {/* Preview Panel */}
      {selectedCommand && <CommandPreviewPanel command={selectedCommand} />}
    </div>
  );
}

// Command input form for collecting command arguments
interface CommandInputFormProps {
  command: PluginCommand;
  onExecute: (args: Record<string, unknown>) => void;
  onCancel: () => void;
  executing: boolean;
}

export function CommandInputForm({
  command,
  onExecute,
  onCancel,
  executing,
}: CommandInputFormProps) {
  const [args, setArgs] = useState<Record<string, unknown>>({});
  const firstInputRef = useRef<HTMLInputElement>(null);

  // Focus first input on mount
  useEffect(() => {
    firstInputRef.current?.focus();
  }, []);

  // Handle form submission
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onExecute(args);
  };

  // Handle escape to cancel
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  // Update arg value
  const updateArg = (name: string, value: unknown) => {
    setArgs((prev) => ({ ...prev, [name]: value }));
  };

  // If no options, just show execute button
  if (!command.options || command.options.length === 0) {
    return (
      <div className={styles.commandForm}>
        <div className={styles.formHeader}>
          <span className={styles.formCommand}>/{command.name}</span>
          <span className={styles.formDescription}>{command.description}</span>
        </div>
        <div className={styles.formActions}>
          <button
            type="button"
            className={styles.cancelButton}
            onClick={onCancel}
            disabled={executing}
          >
            Cancel
          </button>
          <button
            type="button"
            className={styles.executeButton}
            onClick={() => onExecute({})}
            disabled={executing}
          >
            {executing ? "Running..." : "Run Command"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className={styles.commandForm} onSubmit={handleSubmit}>
      <div className={styles.formHeader}>
        <span className={styles.formCommand}>/{command.name}</span>
        <span className={styles.formDescription}>{command.description}</span>
      </div>

      <div className={styles.formFields}>
        {command.options.map((option, index) => (
          <div key={option.name} className={styles.formField}>
            <label className={styles.fieldLabel}>
              {option.name}
              {option.required && <span className={styles.required}>*</span>}
            </label>
            <span className={styles.fieldDescription}>
              {option.description}
            </span>
            {option.type === "boolean" ? (
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={(args[option.name] as boolean) || false}
                  onChange={(e) => updateArg(option.name, e.target.checked)}
                  className={styles.checkbox}
                />
                <span>Enabled</span>
              </label>
            ) : option.type === "number" ? (
              <input
                ref={index === 0 ? firstInputRef : undefined}
                type="number"
                className={styles.input}
                value={(args[option.name] as number) || ""}
                onChange={(e) =>
                  updateArg(option.name, e.target.valueAsNumber || undefined)
                }
                placeholder={`Enter ${option.name}...`}
                required={option.required}
              />
            ) : (
              <input
                ref={index === 0 ? firstInputRef : undefined}
                type="text"
                className={styles.input}
                value={(args[option.name] as string) || ""}
                onChange={(e) =>
                  updateArg(option.name, e.target.value || undefined)
                }
                placeholder={`Enter ${option.name}...`}
                required={option.required}
              />
            )}
          </div>
        ))}
      </div>

      <div className={styles.formActions}>
        <button
          type="button"
          className={styles.cancelButton}
          onClick={onCancel}
          disabled={executing}
        >
          Cancel
        </button>
        <button
          type="submit"
          className={styles.executeButton}
          disabled={executing}
        >
          {executing ? "Running..." : "Run Command"}
        </button>
      </div>
    </form>
  );
}
