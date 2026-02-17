// Appearance settings tab (F019)

import { useSettingsStore } from "../../../stores/settings";
import type {
  ThemeOption,
  MessageDisplayMode,
  FontSizeOption,
} from "@commune/types";
import styles from "./AppearanceTab.module.css";

const THEME_OPTIONS: {
  value: ThemeOption;
  label: string;
  description: string;
}[] = [
  {
    value: "dark",
    label: "Dark",
    description: "Dark background, easy on the eyes",
  },
  {
    value: "light",
    label: "Light",
    description: "Light background, high contrast",
  },
  {
    value: "system",
    label: "System",
    description: "Match your device settings",
  },
];

const MESSAGE_DISPLAY_OPTIONS: {
  value: MessageDisplayMode;
  label: string;
  description: string;
}[] = [
  {
    value: "cozy",
    label: "Cozy",
    description: "Avatars and comfortable spacing",
  },
  {
    value: "compact",
    label: "Compact",
    description: "Dense layout, more messages visible",
  },
];

const FONT_SIZE_OPTIONS: { value: FontSizeOption; label: string }[] = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

// Selectors for optimized re-renders - only re-render when appearance settings change
const selectAppearance = (
  state: ReturnType<typeof useSettingsStore.getState>,
) => state.settings.appearance;
const selectSetTheme = (state: ReturnType<typeof useSettingsStore.getState>) =>
  state.setTheme;
const selectSetCompactMode = (
  state: ReturnType<typeof useSettingsStore.getState>,
) => state.setCompactMode;
const selectSetReducedMotion = (
  state: ReturnType<typeof useSettingsStore.getState>,
) => state.setReducedMotion;
const selectSetMessageDisplay = (
  state: ReturnType<typeof useSettingsStore.getState>,
) => state.setMessageDisplay;
const selectSetFontSize = (
  state: ReturnType<typeof useSettingsStore.getState>,
) => state.setFontSize;
const selectResetAppearance = (
  state: ReturnType<typeof useSettingsStore.getState>,
) => state.resetAppearance;

export function AppearanceTab() {
  // Use selectors to only subscribe to appearance settings, not entire settings object
  const appearance = useSettingsStore(selectAppearance);
  const setTheme = useSettingsStore(selectSetTheme);
  const setCompactMode = useSettingsStore(selectSetCompactMode);
  const setReducedMotion = useSettingsStore(selectSetReducedMotion);
  const setMessageDisplay = useSettingsStore(selectSetMessageDisplay);
  const setFontSize = useSettingsStore(selectSetFontSize);
  const resetAppearance = useSettingsStore(selectResetAppearance);

  return (
    <div className={styles.container}>
      {/* Theme Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Theme</h3>

        <div className={styles.themeOptions}>
          {THEME_OPTIONS.map((option) => (
            <label
              key={option.value}
              className={`${styles.themeOption} ${appearance.theme === option.value ? styles.themeOptionActive : ""}`}
            >
              <input
                type="radio"
                name="theme"
                className={styles.radioHidden}
                checked={appearance.theme === option.value}
                onChange={() => setTheme(option.value)}
              />
              <div
                className={`${styles.themePreview} ${styles[`themePreview${option.value.charAt(0).toUpperCase() + option.value.slice(1)}`]}`}
              >
                <div className={styles.themePreviewSidebar} />
                <div className={styles.themePreviewContent}>
                  <div className={styles.themePreviewLine} />
                  <div className={styles.themePreviewLine} />
                  <div
                    className={styles.themePreviewLine}
                    style={{ width: "60%" }}
                  />
                </div>
              </div>
              <div className={styles.themeInfo}>
                <span className={styles.themeLabel}>{option.label}</span>
                <span className={styles.themeDescription}>
                  {option.description}
                </span>
              </div>
              <div className={styles.radioIndicator}>
                {appearance.theme === option.value && (
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                )}
              </div>
            </label>
          ))}
        </div>
      </div>

      <div className={styles.divider} />

      {/* Display Options Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Display Options</h3>

        <div className={styles.toggleList}>
          <label className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleLabel}>Compact Mode</span>
              <span className={styles.toggleDescription}>
                Reduce spacing throughout the interface for more content
              </span>
            </div>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={appearance.compactMode}
              onChange={(e) => setCompactMode(e.target.checked)}
            />
          </label>

          <label className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleLabel}>Reduced Motion</span>
              <span className={styles.toggleDescription}>
                Minimize animations for accessibility or preference
              </span>
            </div>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={appearance.reducedMotion}
              onChange={(e) => setReducedMotion(e.target.checked)}
            />
          </label>
        </div>
      </div>

      <div className={styles.divider} />

      {/* Message Display Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Message Display</h3>

        <div className={styles.displayOptions}>
          {MESSAGE_DISPLAY_OPTIONS.map((option) => (
            <label
              key={option.value}
              className={`${styles.displayOption} ${appearance.messageDisplay === option.value ? styles.displayOptionActive : ""}`}
            >
              <input
                type="radio"
                name="messageDisplay"
                className={styles.radioHidden}
                checked={appearance.messageDisplay === option.value}
                onChange={() => setMessageDisplay(option.value)}
              />
              <div
                className={`${styles.displayPreview} ${styles[`displayPreview${option.value.charAt(0).toUpperCase() + option.value.slice(1)}`]}`}
              >
                {option.value === "cozy" ? (
                  <>
                    <div className={styles.messageCozy}>
                      <div className={styles.avatar} />
                      <div className={styles.messageContent}>
                        <div className={styles.messageName} />
                        <div className={styles.messageText} />
                      </div>
                    </div>
                    <div className={styles.messageCozy}>
                      <div className={styles.avatar} />
                      <div className={styles.messageContent}>
                        <div className={styles.messageName} />
                        <div className={styles.messageText} />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className={styles.messageCompact}>
                      <div className={styles.messageName} />
                      <div className={styles.messageText} />
                    </div>
                    <div className={styles.messageCompact}>
                      <div className={styles.messageName} />
                      <div className={styles.messageText} />
                    </div>
                    <div className={styles.messageCompact}>
                      <div className={styles.messageName} />
                      <div className={styles.messageText} />
                    </div>
                  </>
                )}
              </div>
              <div className={styles.displayInfo}>
                <span className={styles.displayLabel}>{option.label}</span>
                <span className={styles.displayDescription}>
                  {option.description}
                </span>
              </div>
            </label>
          ))}
        </div>
      </div>

      <div className={styles.divider} />

      {/* Text Size Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Text Size</h3>

        <div className={styles.fontSizeOptions}>
          {FONT_SIZE_OPTIONS.map((option) => (
            <label
              key={option.value}
              className={`${styles.fontSizeOption} ${appearance.fontSize === option.value ? styles.fontSizeOptionActive : ""}`}
            >
              <input
                type="radio"
                name="fontSize"
                className={styles.radioHidden}
                checked={appearance.fontSize === option.value}
                onChange={() => setFontSize(option.value)}
              />
              <span className={styles.fontSizeLabel}>{option.label}</span>
            </label>
          ))}
        </div>
      </div>

      {/* Reset Button */}
      <div className={styles.resetSection}>
        <button className={styles.resetButton} onClick={resetAppearance}>
          Reset to Defaults
        </button>
      </div>
    </div>
  );
}
