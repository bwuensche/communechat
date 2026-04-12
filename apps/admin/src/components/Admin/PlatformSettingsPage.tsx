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

interface SettingsOverrides {
  registrationEnabled: { locked: boolean; value: boolean } | null;
}

export function PlatformSettingsPage() {
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [overrides, setOverrides] = useState<SettingsOverrides>({
    registrationEnabled: null,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const [registrationEnabled, setRegistrationEnabled] = useState(
    DEFAULT_PLATFORM_SETTINGS.registrationEnabled,
  );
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
        const data = (await response.json()) as PlatformSettings & {
          _overrides?: SettingsOverrides;
        };
        const { _overrides, ...settingsData } = data;
        setSettings(settingsData);
        if (_overrides) setOverrides(_overrides);
        setRegistrationEnabled(
          settingsData.registrationEnabled ??
            DEFAULT_PLATFORM_SETTINGS.registrationEnabled,
        );
        setMaxQuality(settingsData.maxScreenShareQuality ?? "none");
        setMaxFileSizeMb(
          settingsData.fileUploadMaxSizeMb ??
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
    (registrationEnabled !==
      (settings.registrationEnabled ??
        DEFAULT_PLATFORM_SETTINGS.registrationEnabled) ||
      maxQuality !== (settings.maxScreenShareQuality ?? "none") ||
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
        registrationEnabled,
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
      setRegistrationEnabled(
        updated.registrationEnabled ??
          DEFAULT_PLATFORM_SETTINGS.registrationEnabled,
      );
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

            <div className={styles.settingsCard}>
              <h2 className={styles.settingsCardTitle}>User Registration</h2>
              <p className={styles.settingsCardDescription}>
                Control whether new users can register accounts. When disabled,
                only admins can create user accounts.
              </p>

              <div className={styles.formGroup}>
                <div className={styles.settingsToggle}>
                  <input
                    id="platform-registration-enabled"
                    type="checkbox"
                    checked={
                      overrides.registrationEnabled?.locked
                        ? false
                        : registrationEnabled
                    }
                    onChange={(e) => setRegistrationEnabled(e.target.checked)}
                    className={styles.settingsToggleSwitch}
                    disabled={!!overrides.registrationEnabled?.locked}
                  />
                  <label
                    className={styles.settingsToggleLabel}
                    htmlFor="platform-registration-enabled"
                  >
                    Allow user self-registration
                  </label>
                </div>
                {overrides.registrationEnabled?.locked && (
                  <div className={styles.settingsLockedNotice}>
                    Locked by REGISTRATION_ENABLED environment variable
                  </div>
                )}
              </div>
            </div>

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
