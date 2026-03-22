// F053: Platform Settings admin page
// Global settings configurable by platform admins

import { useState, useEffect } from "react";
import { AdminLayout } from "./AdminLayout";

import { getCsrfToken, CSRF_HEADER_NAME } from "../../lib/api";
import type { PlatformSettings, ScreenShareQuality } from "@commune/types";
import {
  SCREEN_SHARE_QUALITY_ORDER,
  SCREEN_SHARE_QUALITY_LABELS,
  DEFAULT_PLATFORM_SETTINGS,
} from "@commune/types";
import styles from "./Admin.module.css";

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

export function PlatformSettingsPage() {
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Form state
  const [maxQuality, setMaxQuality] = useState<ScreenShareQuality | "none">(
    "none",
  );
  const [maxFileSizeMb, setMaxFileSizeMb] = useState(
    DEFAULT_PLATFORM_SETTINGS.fileUploadMaxSizeMb,
  );

  useEffect(() => {
    async function fetchSettings() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch("/api/v1/admin/settings", {
          credentials: "include",
        });
        if (!response.ok) {
          throw new Error("Failed to load platform settings");
        }
        const data = (await response.json()) as PlatformSettings;
        setSettings(data);
        setMaxQuality(data.maxScreenShareQuality ?? "none");
        setMaxFileSizeMb(
          data.fileUploadMaxSizeMb ??
            DEFAULT_PLATFORM_SETTINGS.fileUploadMaxSizeMb,
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to load platform settings",
        );
      } finally {
        setLoading(false);
      }
    }

    fetchSettings();
  }, []);

  const hasChanges =
    settings !== null &&
    (maxQuality !== (settings.maxScreenShareQuality ?? "none") ||
      maxFileSizeMb !==
        (settings.fileUploadMaxSizeMb ??
          DEFAULT_PLATFORM_SETTINGS.fileUploadMaxSizeMb));

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const csrfToken = getCsrfToken();
      const patch: Partial<PlatformSettings> = {
        maxScreenShareQuality: maxQuality === "none" ? undefined : maxQuality,
        fileUploadMaxSizeMb: maxFileSizeMb,
      };
      const response = await fetch("/api/v1/admin/settings", {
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
      const updated = (await response.json()) as PlatformSettings;
      setSettings(updated);
      setSuccessMessage("Platform settings saved successfully.");
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout>
      <div className={styles.settingsPage}>
        <h1 className={styles.settingsTitle}>Platform Settings</h1>
        <p className={styles.settingsDescription}>
          Configure platform-wide defaults. Server owners can further restrict
          these limits for their own servers.
        </p>

        {loading && (
          <div className={styles.loading}>
            <div className={styles.spinner} />
            Loading settings...
          </div>
        )}

        {!loading && (
          <>
            {error && (
              <div role="alert" className={styles.error}>
                {error}
              </div>
            )}
            {successMessage && (
              <div role="status" className={styles.settingsSuccess}>
                {successMessage}
              </div>
            )}

            {/* Screen Share section */}
            <div className={styles.settingsCard}>
              <h2 className={styles.settingsCardTitle}>Screen Share</h2>
              <p className={styles.settingsCardDescription}>
                Set the platform-wide maximum screen share quality. Servers
                cannot exceed this limit.
              </p>

              <div className={styles.formGroup}>
                <label
                  className={styles.formLabel}
                  htmlFor="platform-max-quality"
                >
                  Maximum Screen Share Quality
                </label>
                <select
                  id="platform-max-quality"
                  value={maxQuality}
                  onChange={(e) =>
                    setMaxQuality(e.target.value as ScreenShareQuality | "none")
                  }
                  className={styles.formSelect}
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
            <div className={styles.settingsCard}>
              <h2 className={styles.settingsCardTitle}>File Uploads</h2>
              <p className={styles.settingsCardDescription}>
                Set the platform-wide maximum file upload size. Servers cannot
                exceed this limit.
              </p>

              <div className={styles.formGroup}>
                <label
                  className={styles.formLabel}
                  htmlFor="platform-max-file-size"
                >
                  Maximum File Size (MB)
                </label>
                <input
                  id="platform-max-file-size"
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
                  className={styles.formInput}
                  style={{ maxWidth: "120px" }}
                />
              </div>
            </div>

            <div className={styles.settingsActions}>
              <button
                className={`${styles.button} ${styles.primary}`}
                onClick={handleSave}
                disabled={saving || !hasChanges}
                type="button"
              >
                {saving ? "Saving..." : "Save Settings"}
              </button>
            </div>
          </>
        )}
      </div>
    </AdminLayout>
  );
}
