// Privacy settings tab (F019)

import { useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore } from "../../../stores/settings";
import { useAuthStore } from "../../../stores/auth";
import type { VisibilityOption } from "@commune/types";
import styles from "./PrivacyTab.module.css";

const VISIBILITY_OPTIONS: { value: VisibilityOption; label: string }[] = [
  { value: "everyone", label: "Everyone" },
  { value: "friends", label: "Friends Only" },
  { value: "nobody", label: "Nobody" },
];

const VALID_VISIBILITY_VALUES: VisibilityOption[] = [
  "everyone",
  "friends",
  "nobody",
];

/**
 * Type guard to validate visibility option values
 */
function isVisibilityOption(value: string): value is VisibilityOption {
  return VALID_VISIBILITY_VALUES.includes(value as VisibilityOption);
}

export function PrivacyTab() {
  const {
    settings,
    setShowActivityStatus,
    setShowTypingIndicator,
    setAllowDirectMessages,
    resetPrivacy,
  } = useSettingsStore(
    useShallow((s) => ({
      settings: s.settings,
      setShowActivityStatus: s.setShowActivityStatus,
      setShowTypingIndicator: s.setShowTypingIndicator,
      setAllowDirectMessages: s.setAllowDirectMessages,
      resetPrivacy: s.resetPrivacy,
    })),
  );
  const userVisibility = useAuthStore(
    (state) => state.user?.showActivityStatus,
  );
  const updateProfile = useAuthStore((state) => state.updateProfile);

  useEffect(() => {
    if (
      userVisibility &&
      userVisibility !== settings.privacy.showActivityStatus
    ) {
      setShowActivityStatus(userVisibility);
    }
  }, [
    userVisibility,
    settings.privacy.showActivityStatus,
    setShowActivityStatus,
  ]);

  return (
    <div className={styles.container}>
      {/* Activity Status Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Activity Status</h3>

        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>
              Who can see your online status
            </span>
            <span className={styles.settingDescription}>
              Control who can see when you&apos;re online, idle, or in Do Not
              Disturb mode
            </span>
          </div>
          <div className={styles.selectWrapper}>
            <select
              id="activity-status-select"
              className={styles.select}
              value={settings.privacy.showActivityStatus}
              onChange={(e) => {
                const value = e.target.value;
                if (isVisibilityOption(value)) {
                  setShowActivityStatus(value);
                  updateProfile({ showActivityStatus: value }).catch((err) => {
                    console.error("Failed to update activity visibility:", err);
                  });
                }
              }}
            >
              {VISIBILITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <svg
              className={styles.selectIcon}
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
        </div>
      </div>

      <div className={styles.divider} />

      {/* Typing Indicators Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Chat Behavior</h3>

        <label className={styles.toggleRow}>
          <div className={styles.toggleInfo}>
            <span className={styles.toggleLabel}>Show Typing Indicator</span>
            <span className={styles.toggleDescription}>
              Let others see when you&apos;re typing a message. When disabled,
              others won&apos;t see &quot;User is typing...&quot;
            </span>
          </div>
          <input
            type="checkbox"
            className={styles.checkbox}
            checked={settings.privacy.showTypingIndicator}
            onChange={(e) => setShowTypingIndicator(e.target.checked)}
          />
        </label>
      </div>

      <div className={styles.divider} />

      {/* Direct Messages Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Direct Messages</h3>

        <div className={styles.settingRow}>
          <div className={styles.settingInfo}>
            <span className={styles.settingLabel}>
              Who can send you direct messages
            </span>
            <span className={styles.settingDescription}>
              Control who can start direct message conversations with you
            </span>
          </div>
          <div className={styles.selectWrapper}>
            <select
              id="direct-messages-select"
              className={styles.select}
              value={settings.privacy.allowDirectMessages}
              onChange={(e) => {
                const value = e.target.value;
                if (isVisibilityOption(value)) {
                  setAllowDirectMessages(value);
                }
              }}
            >
              {VISIBILITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <svg
              className={styles.selectIcon}
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </div>
        </div>

        <p className={styles.infoText}>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="16" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12.01" y2="8" />
          </svg>
          Server members and friends can always message you in shared servers
        </p>
      </div>

      {/* Privacy Notice */}
      <div className={styles.notice}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        </svg>
        <span>
          Activity status visibility syncs to your account. Other privacy
          settings remain local to this device until full server-side support is
          added.
        </span>
      </div>

      {/* Reset Button */}
      <div className={styles.resetSection}>
        <button className={styles.resetButton} onClick={resetPrivacy}>
          Reset to Defaults
        </button>
      </div>
    </div>
  );
}
