// CommandAutocomplete component (F021f)
// Auto-suggest popup for /command in message composer

import { useEffect, useRef, useCallback, useState } from 'react';
import { type PluginCommand, filterCommandsByPrefix } from '../../stores/plugins';
import styles from './CommandAutocomplete.module.css';

const MAX_RESULTS = 8;

interface CommandAutocompleteProps {
  /** Available commands to search */
  commands: PluginCommand[];
  /** The search query (text after the slash) */
  query: string;
  /** Position for the popup */
  position: { top: number; left: number };
  /** Currently selected index */
  selectedIndex: number;
  /** Called when a command is selected */
  onSelect: (command: PluginCommand) => void;
  /** Called when the popup should close */
  onClose: () => void;
  /** Called to update the selected index */
  onSelectedIndexChange: (index: number) => void;
}

export function CommandAutocomplete({
  commands,
  query,
  position,
  selectedIndex,
  onSelect,
  onClose,
  onSelectedIndexChange,
}: CommandAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const results = filterCommandsByPrefix(commands, query).slice(0, MAX_RESULTS);

  // Handle click outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    // Delay adding listener to avoid immediate close
    const timeoutId = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside);
    }, 50);

    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [onClose]);

  // Handle keyboard navigation
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      switch (event.key) {
        case 'ArrowDown':
          event.preventDefault();
          onSelectedIndexChange(Math.min(selectedIndex + 1, results.length - 1));
          break;
        case 'ArrowUp':
          event.preventDefault();
          onSelectedIndexChange(Math.max(selectedIndex - 1, 0));
          break;
        case 'Enter':
        case 'Tab': {
          const selectedCommand = results[selectedIndex];
          if (results.length > 0 && selectedIndex >= 0 && selectedCommand) {
            event.preventDefault();
            onSelect(selectedCommand);
          }
          break;
        }
        case 'Escape':
          event.preventDefault();
          onClose();
          break;
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [results, selectedIndex, onSelect, onClose, onSelectedIndexChange]);

  // Scroll selected item into view
  useEffect(() => {
    if (selectedIndex >= 0 && containerRef.current) {
      const items = containerRef.current.querySelectorAll('[data-command-item]');
      items[selectedIndex]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [selectedIndex]);

  const handleItemClick = useCallback(
    (command: PluginCommand) => {
      onSelect(command);
    },
    [onSelect]
  );

  const handleItemHover = useCallback(
    (index: number) => {
      onSelectedIndexChange(index);
    },
    [onSelectedIndexChange]
  );

  // Don't render if no commands available
  if (commands.length === 0) {
    return null;
  }

  // Don't render if no results match
  if (results.length === 0 && query.length > 0) {
    return (
      <div
        ref={containerRef}
        className={styles.autocomplete}
        style={{ top: position.top, left: position.left }}
      >
        <div className={styles.noResults}>
          No commands matching "/{query}"
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={styles.autocomplete}
      style={{ top: position.top, left: position.left }}
      role="listbox"
      aria-label="Command suggestions"
    >
      <div className={styles.header}>
        <span className={styles.headerIcon}>⌘</span>
        <span className={styles.headerText}>Commands</span>
      </div>
      {results.map((command, index) => (
        <button
          key={`${command.pluginId}-${command.name}`}
          type="button"
          data-command-item
          className={`${styles.option} ${index === selectedIndex ? styles.selected : ''}`}
          onClick={() => handleItemClick(command)}
          onMouseEnter={() => handleItemHover(index)}
          role="option"
          aria-selected={index === selectedIndex}
        >
          <div className={styles.commandInfo}>
            <span className={styles.commandName}>/{command.name}</span>
            <span className={styles.commandDescription}>{command.description}</span>
          </div>
          {command.options && command.options.length > 0 && (
            <span className={styles.optionsBadge}>
              {command.options.length} option{command.options.length !== 1 ? 's' : ''}
            </span>
          )}
        </button>
      ))}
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
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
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
            {executing ? 'Running...' : 'Run Command'}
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
            <span className={styles.fieldDescription}>{option.description}</span>
            {option.type === 'boolean' ? (
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  checked={args[option.name] as boolean || false}
                  onChange={(e) => updateArg(option.name, e.target.checked)}
                  className={styles.checkbox}
                />
                <span>Enabled</span>
              </label>
            ) : option.type === 'number' ? (
              <input
                ref={index === 0 ? firstInputRef : undefined}
                type="number"
                className={styles.input}
                value={args[option.name] as number || ''}
                onChange={(e) => updateArg(option.name, e.target.valueAsNumber || undefined)}
                placeholder={`Enter ${option.name}...`}
                required={option.required}
              />
            ) : (
              <input
                ref={index === 0 ? firstInputRef : undefined}
                type="text"
                className={styles.input}
                value={args[option.name] as string || ''}
                onChange={(e) => updateArg(option.name, e.target.value || undefined)}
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
          {executing ? 'Running...' : 'Run Command'}
        </button>
      </div>
    </form>
  );
}
