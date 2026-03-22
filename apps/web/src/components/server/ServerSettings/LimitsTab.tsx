// F053: Limits tab for Server Settings
// Controls screen share quality cap and file upload limits

import { useState, useEffect } from "react";
import type { ServerSettings, ScreenShareQuality } from "@commune/types";
import {
  SCREEN_SHARE_QUALITY_ORDER,
  SCREEN_SHARE_QUALITY_LABELS,
  DEFAULT_SERVER_SETTINGS,
} from "@commune/types";
import { getCsrfToken, CSRF_HEADER_NAME } from "../../../lib/api";
import styles from "./ServerSettings.module.css";

interface LimitsTabProps {
  serverId: string;
}

const QUALITY_OPTIONS: Array<{
  value: ScreenShareQuality | "none";
  label: string;
}> = [
  { value: "none", label: "No limit" },
  ...SCREEN_SHARE_QUALITY_ORDER.map((q) => ({
    value: q,
    label: SCREEN_SHARE_QUALITY_LABELS[q],
  })),
];

export function LimitsTab({ serverId }: LimitsTabProps) {
  const [settings, setSettings] = useState<ServerSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Local form state
  const [screenShareEnabled, setScreenShareEnabled] = useState(
    DEFAULT_SERVER_SETTINGS.screenShareEnabled,
  );
  const [maxQuality, setMaxQuality] = useState<ScreenShareQuality | "none">(
    "none",
  );
  const [fileUploadEnabled, setFileUploadEnabled] = useState(
    DEFAULT_SERVER_SETTINGS.fileUploadEnabled,
  );
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(
    DEFAULT_SERVER_SETTINGS.fileUploadMaxSizeMb,
  );

  useEffect(() => {
    async function fetchSettings() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/v1/servers/${serverId}/settings`, {
          credentials: "include",
        });
        if (!response.ok) {
          throw new Error("Failed to load settings");
        }
        const data = (await response.json()) as ServerSettings;
        setSettings(data);
        setScreenShareEnabled(
          data.screenShareEnabled ?? DEFAULT_SERVER_SETTINGS.screenShareEnabled,
        );
        setMaxQuality(data.maxScreenShareQuality ?? "none");
        setFileUploadEnabled(
          data.fileUploadEnabled ?? DEFAULT_SERVER_SETTINGS.fileUploadEnabled,
        );
        setMaxFileSizeMb(
          data.fileUploadMaxSizeMb ??
            DEFAULT_SERVER_SETTINGS.fileUploadMaxSizeMb,
        );
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load settings",
        );
      } finally {
        setLoading(false);
      }
    }

    fetchSettings();
  }, [serverId]);

  const hasChanges =
    settings !== null &&
    (screenShareEnabled !==
      (settings.screenShareEnabled ??
        DEFAULT_SERVER_SETTINGS.screenShareEnabled) ||
      maxQuality !== (settings.maxScreenShareQuality ?? "none") ||
      fileUploadEnabled !==
        (settings.fileUploadEnabled ??
          DEFAULT_SERVER_SETTINGS.fileUploadEnabled) ||
      maxFileSizeMb !==
        (settings.fileUploadMaxSizeMb ??
          DEFAULT_SERVER_SETTINGS.fileUploadMaxSizeMb));

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const csrfToken = getCsrfToken();
      const patch: Partial<ServerSettings> = {
        screenShareEnabled,
        maxScreenShareQuality: maxQuality === "none" ? undefined : maxQuality,
        fileUploadEnabled,
        fileUploadMaxSizeMb: maxFileSizeMb,
      };
      const response = await fetch(`/api/v1/servers/${serverId}/settings`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(csrfToken ? { [CSRF_HEADER_NAME]: csrfToken } : {}),
        },
        credentials: "include",
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        const body = (await response.json()) as { message?: string };
        throw new Error(body.message ?? "Failed to save settings");
      }
      const updated = (await response.json()) as ServerSettings;
      setSettings(updated);
      setSuccessMessage("Settings saved.");
      setTimeout(() => setSuccessMessage(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className={styles.tabContent}>
        <div className={styles.loadingRow}>
          <div className={styles.loadingSpinner} />
          Loading settings...
        </div>
      </div>
    );
  }

  return (
    <div className={styles.tabContent}>
      {error && (
        <div role="alert" className={styles.errorMessage}>
          {error}
        </div>
      )}
      {successMessage && (
        <div role="status" className={styles.successMessage}>
          {successMessage}
        </div>
      )}

      {/* Screen Share section */}
      <h3 className={styles.sectionHeading}>Screen Share</h3>
      <div className={styles.settingsSection}>
        <label className={styles.toggleRow}>
          <span className={styles.toggleLabel}>Enable screen sharing</span>
          <input
            type="checkbox"
            checked={screenShareEnabled}
            onChange={(e) => setScreenShareEnabled(e.target.checked)}
            className={styles.toggle}
          />
        </label>

        <div
          className={`${styles.fieldRow} ${!screenShareEnabled ? styles.fieldRowDisabled : ""}`}
        >
          <label
            className={styles.fieldLabel}
            htmlFor={`max-quality-${serverId}`}
          >
            Maximum quality
          </label>
          <select
            id={`max-quality-${serverId}`}
            value={maxQuality}
            onChange={(e) =>
              setMaxQuality(e.target.value as ScreenShareQuality | "none")
            }
            disabled={!screenShareEnabled}
            className={styles.selectInput}
          >
            {QUALITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* File Uploads section */}
      <h3 className={styles.sectionHeading}>File Uploads</h3>
      <div className={styles.settingsSection}>
        <label className={styles.toggleRow}>
          <span className={styles.toggleLabel}>Enable file uploads</span>
          <input
            type="checkbox"
            checked={fileUploadEnabled}
            onChange={(e) => setFileUploadEnabled(e.target.checked)}
            className={styles.toggle}
          />
        </label>

        <div
          className={`${styles.fieldRow} ${!fileUploadEnabled ? styles.fieldRowDisabled : ""}`}
        >
          <label
            className={styles.fieldLabel}
            htmlFor={`max-file-size-${serverId}`}
          >
            Maximum file size (MB)
          </label>
          <input
            id={`max-file-size-${serverId}`}
            type="number"
            min={1}
            max={100}
            step={1}
            value={maxFileSizeMb}
            onChange={(e) =>
              setMaxFileSizeMb(
                Math.min(100, Math.max(1, Number(e.target.value))),
              )
            }
            disabled={!fileUploadEnabled}
            className={styles.numberInput}
          />
        </div>
      </div>

      {hasChanges && (
        <div className={styles.actions}>
          <button
            className={styles.cancelButton}
            onClick={() => {
              if (!settings) return;
              setScreenShareEnabled(
                settings.screenShareEnabled ??
                  DEFAULT_SERVER_SETTINGS.screenShareEnabled,
              );
              setMaxQuality(settings.maxScreenShareQuality ?? "none");
              setFileUploadEnabled(
                settings.fileUploadEnabled ??
                  DEFAULT_SERVER_SETTINGS.fileUploadEnabled,
              );
              setMaxFileSizeMb(
                settings.fileUploadMaxSizeMb ??
                  DEFAULT_SERVER_SETTINGS.fileUploadMaxSizeMb,
              );
            }}
            disabled={saving}
            type="button"
          >
            Reset
          </button>
          <button
            className={styles.saveButton}
            onClick={handleSave}
            disabled={saving}
            type="button"
          >
            {saving ? "Saving..." : "Save Settings"}
          </button>
        </div>
      )}
    </div>
  );
}
