// Voice and video settings tab (F019)

import { useState, useEffect, useCallback } from "react";
import { useShallow } from "zustand/react/shallow";
import { useSettingsStore } from "../../../stores/settings";
import type { ScreenShareQuality } from "@commune/types";
import { SCREEN_SHARE_QUALITY_LABELS } from "@commune/types";
import styles from "./VoiceVideoTab.module.css";

/**
 * Type-safe array of screen share quality options
 */
const SCREEN_SHARE_QUALITIES: ScreenShareQuality[] = [
  "720p30",
  "1080p30",
  "1080p60",
  "1440p30",
  "1440p60",
];

export function VoiceVideoTab() {
  const {
    settings,
    setEchoCancellation,
    setNoiseSuppression,
    setAutoGainControl,
    setVoiceSensitivity,
    setPushToTalkKey,
    setDefaultScreenShareQuality,
    setNoiseGateEnabled,
    resetVoice,
  } = useSettingsStore(
    useShallow((s) => ({
      settings: s.settings,
      setEchoCancellation: s.setEchoCancellation,
      setNoiseSuppression: s.setNoiseSuppression,
      setAutoGainControl: s.setAutoGainControl,
      setVoiceSensitivity: s.setVoiceSensitivity,
      setPushToTalkKey: s.setPushToTalkKey,
      setDefaultScreenShareQuality: s.setDefaultScreenShareQuality,
      setNoiseGateEnabled: s.setNoiseGateEnabled,
      resetVoice: s.resetVoice,
    })),
  );

  const [isCapturingKey, setIsCapturingKey] = useState(false);

  /**
   * Format a key for display
   */
  const formatKey = (key: string): string => {
    const keyMap: Record<string, string> = {
      " ": "Space",
      Control: "Ctrl",
      ArrowUp: "↑",
      ArrowDown: "↓",
      ArrowLeft: "←",
      ArrowRight: "→",
    };
    return keyMap[key] || key;
  };

  /**
   * Handle key capture for push-to-talk
   */
  const handleKeyCapture = useCallback(
    (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      // Escape cancels capture
      if (e.key === "Escape") {
        setIsCapturingKey(false);
        return;
      }

      // Set the captured key
      setPushToTalkKey(e.key);
      setIsCapturingKey(false);
    },
    [setPushToTalkKey],
  );

  // Listen for key capture
  useEffect(() => {
    if (isCapturingKey) {
      window.addEventListener("keydown", handleKeyCapture);
      return () => {
        window.removeEventListener("keydown", handleKeyCapture);
      };
    }
  }, [isCapturingKey, handleKeyCapture]);

  /**
   * Start key capture mode
   */
  const startKeyCapture = () => {
    setIsCapturingKey(true);
  };

  /**
   * Clear push-to-talk key
   */
  const clearPushToTalkKey = () => {
    setPushToTalkKey(null);
  };

  return (
    <div className={styles.container}>
      {/* Audio Processing Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Audio Processing</h3>
        <p className={styles.sectionDescription}>
          These settings affect how your microphone input is processed during
          voice calls.
        </p>

        <div className={styles.toggleList}>
          <label className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleLabel}>Echo Cancellation</span>
              <span className={styles.toggleDescription}>
                Reduces echo from your speakers being picked up by your
                microphone
              </span>
            </div>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={settings.voice.echoCancellation}
              onChange={(e) => setEchoCancellation(e.target.checked)}
            />
          </label>

          <label className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleLabel}>Noise Suppression</span>
              <span className={styles.toggleDescription}>
                Filters out background noise like keyboard typing or fans
              </span>
            </div>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={settings.voice.noiseSuppression}
              onChange={(e) => setNoiseSuppression(e.target.checked)}
            />
          </label>

          <label className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleLabel}>Automatic Gain Control</span>
              <span className={styles.toggleDescription}>
                Automatically adjusts your microphone volume to maintain
                consistent levels
              </span>
            </div>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={settings.voice.autoGainControl}
              onChange={(e) => setAutoGainControl(e.target.checked)}
            />
          </label>
        </div>
      </div>

      <div className={styles.divider} />

      {/* Voice Sensitivity Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Voice Activation</h3>

        <div className={styles.toggleList}>
          <label className={styles.toggleRow}>
            <div className={styles.toggleInfo}>
              <span className={styles.toggleLabel}>Noise Gate</span>
              <span className={styles.toggleDescription}>
                Automatically mutes your microphone when you're not speaking to
                filter out background noise like keyboard typing
              </span>
            </div>
            <input
              type="checkbox"
              className={styles.checkbox}
              checked={settings.voice.noiseGateEnabled}
              onChange={(e) => setNoiseGateEnabled(e.target.checked)}
            />
          </label>
        </div>

        <div className={styles.sliderRow}>
          <span className={styles.sliderLabel}>Sensitivity</span>
          <div className={styles.sliderControl}>
            <input
              type="range"
              className={styles.slider}
              min="0"
              max="100"
              value={settings.voice.voiceSensitivity}
              onChange={(e) =>
                setVoiceSensitivity(parseInt(e.target.value, 10))
              }
            />
            <span className={styles.sliderValue}>
              {settings.voice.voiceSensitivity}%
            </span>
          </div>
        </div>
        <p className={styles.sliderHint}>
          Controls when your voice is detected. Higher sensitivity picks up
          quieter sounds. This affects both the speaking indicator and noise
          gate threshold.
        </p>
      </div>

      <div className={styles.divider} />

      {/* Push-to-Talk Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Push-to-Talk</h3>
        <p className={styles.sectionDescription}>
          Set a key to hold while speaking. Your microphone will be muted unless
          the key is held.
        </p>

        <div className={styles.keybindRow}>
          <span className={styles.keybindLabel}>Keybind</span>
          <div className={styles.keybindControl}>
            {isCapturingKey ? (
              <div className={styles.keybindCapturing}>Press any key...</div>
            ) : settings.voice.pushToTalkKey ? (
              <>
                <span className={styles.keybindKey}>
                  {formatKey(settings.voice.pushToTalkKey)}
                </span>
                <button
                  className={styles.keybindClear}
                  onClick={clearPushToTalkKey}
                  title="Clear keybind"
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              </>
            ) : (
              <button className={styles.keybindSet} onClick={startKeyCapture}>
                Set Keybind
              </button>
            )}
          </div>
        </div>
      </div>

      <div className={styles.divider} />

      {/* Screen Share Quality Section */}
      <div className={styles.section}>
        <h3 className={styles.sectionTitle}>Screen Share Quality</h3>
        <p className={styles.sectionDescription}>
          Default quality when sharing your screen. Higher quality uses more
          bandwidth.
        </p>

        <div
          className={styles.qualityOptions}
          role="radiogroup"
          aria-label="Screen share quality"
        >
          {SCREEN_SHARE_QUALITIES.map((quality) => (
            <label key={quality} className={styles.qualityOption}>
              <input
                type="radio"
                name="screenShareQuality"
                className={styles.radio}
                checked={settings.voice.defaultScreenShareQuality === quality}
                onChange={() => setDefaultScreenShareQuality(quality)}
              />
              <span className={styles.qualityLabel}>
                {SCREEN_SHARE_QUALITY_LABELS[quality]}
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Reset Button */}
      <div className={styles.resetSection}>
        <button className={styles.resetButton} onClick={resetVoice}>
          Reset to Defaults
        </button>
      </div>
    </div>
  );
}
