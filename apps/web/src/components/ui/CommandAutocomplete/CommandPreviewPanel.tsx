// CommandPreviewPanel component (F030)
// Shows command details and options in a preview panel

import type { SlashCommand as PluginCommand } from "../../../lib/command-types";
import styles from "./CommandAutocomplete.module.css";

interface CommandPreviewPanelProps {
  command: PluginCommand;
}

export function CommandPreviewPanel({ command }: CommandPreviewPanelProps) {
  const hasOptions = command.options && command.options.length > 0;

  return (
    <div
      className={styles.previewPanel}
      role="complementary"
      aria-label="Command preview"
    >
      <div className={styles.previewHeader}>
        <span className={styles.previewCommandName}>/{command.name}</span>
        {command.pluginId !== "builtin" && (
          <span className={styles.previewPluginBadge}>Plugin</span>
        )}
      </div>

      <p className={styles.previewDescription}>{command.description}</p>

      {hasOptions && (
        <div className={styles.previewOptions}>
          <span className={styles.previewOptionsHeader}>Options</span>
          <ul className={styles.previewOptionsList}>
            {command.options.map((option) => (
              <li key={option.name} className={styles.previewOption}>
                <span className={styles.previewOptionName}>
                  {option.name}
                  {option.required && (
                    <span className={styles.required}>*</span>
                  )}
                </span>
                <span className={styles.previewOptionType}>{option.type}</span>
                <span className={styles.previewOptionDescription}>
                  {option.description}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={styles.previewFooter}>
        <span className={styles.previewHint}>
          Press <kbd>Enter</kbd> or <kbd>Tab</kbd> to select
        </span>
      </div>
    </div>
  );
}
