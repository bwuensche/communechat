// Notification settings tab (F019)

import { useState, useEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore, isInQuietHours } from "../../../stores/settings";
import { notificationService } from "../../../services/notifications";
import type { NotificationPermission } from "../../../services/notifications";
import styles from "./NotificationsTab.module.css";

/**
 * Validates quiet hours time range
 * Returns null if valid, or an error message if invalid
 */
function validateQuietHours(start: string, end: string): string | null {
  // Check format (HH:MM)
  const timeRegex = /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/;
  if (!timeRegex.test(start) || !timeRegex.test(end)) {
    return "Invalid time format. Use HH:MM.";
  }

  // Same time is invalid (0-minute quiet hours)
  if (start === end) {
    return "Start and end times cannot be the same.";
  }

  return null;
}

const NOTIFICATION_TYPE_LABELS = {
  messages: { label: "Messages", description: "New messages in channels" },
  mentions: { label: "Mentions", description: "@mentions and @everyone" },
  directMessages: {
    label: "Direct Messages",
    description: "Private messages from others",
  },
  voiceActivity: {
    label: "Voice Activity",
    description: "Users joining/leaving voice channels",
  },
};

export function NotificationsTab() {
  const {
    settings,
    setDesktopNotificationsEnabled,
    setNotificationType,
    setQuietHoursEnabled,
    setQuietHoursStart,
    setQuietHoursEnd,
    resetNotifications,
  } = useSettingsStore(
    useShallow((s) => ({
      settings: s.settings,
      setDesktopNotificationsEnabled: s.setDesktopNotificationsEnabled,
      setNotificationType: s.setNotificationType,
      setQuietHoursEnabled: s.setQuietHoursEnabled,
      setQuietHoursStart: s.setQuietHoursStart,
      setQuietHoursEnd: s.setQuietHoursEnd,
      resetNotifications: s.resetNotifications,
    })),
  );

  const [permission, setPermission] =
    useState<NotificationPermission>("default");
  const [isQuietNow, setIsQuietNow] = useState(false);

  // Validate quiet hours
  const quietHoursError = useMemo(() => {
    if (!settings.notifications.quietHours.enabled) return null;
    return validateQuietHours(
      settings.notifications.quietHours.start,
      settings.notifications.quietHours.end,
    );
  }, [settings.notifications.quietHours]);

  // Check notification permission on mount
  useEffect(() => {
    setPermission(notificationService.getPermission());
  }, []);

  // Update quiet hours status
  useEffect(() => {
    const checkQuietHours = () => {
      setIsQuietNow(isInQuietHours());
    };

    checkQuietHours();
    const interval = setInterval(checkQuietHours, 60000); // Check every minute

    return () => clearInterval(interval);
  }, [settings.notifications.quietHours]);

  /**
   * Request notification permission
   */
  const handleRequestPermission = async () => {
    const result = await notificationService.requestPermission();
    setPermission(result);

    if (result === "granted") {
      setDesktopNotificationsEnabled(true);
    }
  };

  /**
   * Send a test notification
   */
  const handleTestNotification = () => {
    notificationService.showPreview();
  };

  /**
   * Toggle desktop notifications
   */
  const handleToggleDesktop = (enabled: boolean) => {
    if (enabled && permission !== "granted") {
      handleRequestPermission();
    } else {
      setDesktopNotificationsEnabled(enabled);
    }
  };

  const canEnableNotifications = permission === "granted";
  const isDenied = permission === "denied";

  return (
    <div className={styles.container}>
      {/* Desktop Notifications Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Desktop Notifications</h3>

        {isDenied ? (
          <div className={styles.permissionDenied}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="15" y1="9" x2="9" y2="15" />
              <line x1="9" y1="9" x2="15" y2="15" />
            </svg>
            <div className={styles.permissionDeniedText}>
              <p className={styles.permissionDeniedTitle}>
                Notifications Blocked
              </p>
              <p className={styles.permissionDeniedDescription}>
                You&apos;ve blocked notifications. To enable them, click the
                lock icon in your browser&apos;s address bar and allow
                notifications.
              </p>
            </div>
          </div>
        ) : (
          <>
            <label className={styles.toggleRow}>
              <div className={styles.toggleInfo}>
                <span className={styles.toggleLabel}>
                  Enable Desktop Notifications
                </span>
                <span className={styles.toggleDescription}>
                  Receive notifications even when Commune isn&apos;t focused
                </span>
              </div>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={
                  settings.notifications.desktopEnabled &&
                  canEnableNotifications
                }
                onChange={(e) => handleToggleDesktop(e.target.checked)}
              />
            </label>

            {canEnableNotifications &&
              settings.notifications.desktopEnabled && (
                <button
                  className={styles.testButton}
                  onClick={handleTestNotification}
                >
                  Send Test Notification
                </button>
              )}
          </>
        )}
      </div>

      <div className={styles.divider} />

      {/* Notification Types Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Notification Types</h3>
        <p className={styles.sectionDescription}>
          Choose which events trigger notifications
        </p>

        <div className={styles.toggleList}>
          {(
            Object.keys(NOTIFICATION_TYPE_LABELS) as Array<
              keyof typeof NOTIFICATION_TYPE_LABELS
            >
          ).map((type) => (
            <label key={type} className={styles.toggleRow}>
              <div className={styles.toggleInfo}>
                <span className={styles.toggleLabel}>
                  {NOTIFICATION_TYPE_LABELS[type].label}
                </span>
                <span className={styles.toggleDescription}>
                  {NOTIFICATION_TYPE_LABELS[type].description}
                </span>
              </div>
              <input
                type="checkbox"
                className={styles.checkbox}
                checked={settings.notifications.types[type]}
                onChange={(e) => setNotificationType(type, e.target.checked)}
              />
            </label>
          ))}
        </div>
      </div>

      <div className={styles.divider} />

      {/* Quiet Hours Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Quiet Hours</h3>
        <p className={styles.sectionDescription}>
          Pause notifications during specific hours
        </p>

        <label className={styles.toggleRow}>
          <div className={styles.toggleInfo}>
            <span className={styles.toggleLabel}>
              Enable Quiet Hours
              {isQuietNow && settings.notifications.quietHours.enabled && (
                <span className={styles.quietBadge}>Active now</span>
              )}
            </span>
            <span className={styles.toggleDescription}>
              Mute desktop notifications during the specified time period
            </span>
          </div>
          <input
            type="checkbox"
            className={styles.checkbox}
            checked={settings.notifications.quietHours.enabled}
            onChange={(e) => setQuietHoursEnabled(e.target.checked)}
          />
        </label>

        {settings.notifications.quietHours.enabled && (
          <>
            <div className={styles.timeRange}>
              <div className={styles.timeInput}>
                <label htmlFor="quiet-hours-start" className={styles.timeLabel}>
                  From
                </label>
                <input
                  type="time"
                  id="quiet-hours-start"
                  className={`${styles.time} ${quietHoursError ? styles.timeError : ""}`}
                  value={settings.notifications.quietHours.start}
                  onChange={(e) => setQuietHoursStart(e.target.value)}
                  aria-describedby={
                    quietHoursError ? "quiet-hours-error" : undefined
                  }
                />
              </div>
              <span className={styles.timeSeparator}>to</span>
              <div className={styles.timeInput}>
                <label htmlFor="quiet-hours-end" className={styles.timeLabel}>
                  Until
                </label>
                <input
                  type="time"
                  id="quiet-hours-end"
                  className={`${styles.time} ${quietHoursError ? styles.timeError : ""}`}
                  value={settings.notifications.quietHours.end}
                  onChange={(e) => setQuietHoursEnd(e.target.value)}
                  aria-describedby={
                    quietHoursError ? "quiet-hours-error" : undefined
                  }
                />
              </div>
            </div>
            {quietHoursError && (
              <div
                id="quiet-hours-error"
                className={styles.validationError}
                role="alert"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                {quietHoursError}
              </div>
            )}
            {!quietHoursError &&
              settings.notifications.quietHours.start >
                settings.notifications.quietHours.end && (
                <p className={styles.quietHoursHint}>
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
                  Quiet hours will span overnight (e.g.,{" "}
                  {settings.notifications.quietHours.start} to{" "}
                  {settings.notifications.quietHours.end} next day)
                </p>
              )}
          </>
        )}
      </div>

      {/* Reset Button */}
      <div className={styles.resetSection}>
        <button className={styles.resetButton} onClick={resetNotifications}>
          Reset to Defaults
        </button>
      </div>
    </div>
  );
}
