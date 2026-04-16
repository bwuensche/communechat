// Screen Share modal component for quality selection (F007, F053)

import { useState, useEffect, useId } from "react";
import { useShallow } from "zustand/react/shallow";
import { useVoiceStore, type ScreenShareQuality } from "../../../stores/voice";
import { useSettingsStore } from "../../../stores/settings";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import { SCREEN_SHARE_QUALITY_ORDER } from "@commune/types";
import { capScreenShareQuality } from "@commune/types";
import styles from "./ScreenShareModal.module.css";

interface ScreenShareModalProps {
  onClose: () => void;
  /** Server's max allowed quality. Undefined means no server limit. */
  maxQuality?: ScreenShareQuality;
}

const ALL_QUALITY_OPTIONS: {
  value: ScreenShareQuality;
  label: string;
  description: string;
}[] = [
  { value: "720p30", label: "720p 30fps", description: "Lower bandwidth" },
  { value: "1080p30", label: "1080p 30fps", description: "Balanced quality" },
  { value: "1080p60", label: "1080p 60fps", description: "High quality" },
  { value: "1440p30", label: "1440p 30fps", description: "Higher resolution" },
  { value: "1440p60", label: "1440p 60fps", description: "Best quality" },
];

export function ScreenShareModal({
  onClose,
  maxQuality,
}: ScreenShareModalProps) {
  const { settings } = useSettingsStore(
    useShallow((s) => ({ settings: s.settings })),
  );
  const { startScreenShare, screenShareError } = useVoiceStore(
    useShallow((s) => ({
      startScreenShare: s.startScreenShare,
      screenShareError: s.screenShareError,
    })),
  );

  // Filter quality options to those at or below maxQuality
  const qualityOptions = maxQuality
    ? ALL_QUALITY_OPTIONS.filter((opt) => {
        const optIdx = SCREEN_SHARE_QUALITY_ORDER.indexOf(opt.value);
        const maxIdx = SCREEN_SHARE_QUALITY_ORDER.indexOf(maxQuality);
        return optIdx <= maxIdx;
      })
    : ALL_QUALITY_OPTIONS;

  const isLimited = maxQuality !== undefined;

  // Clamp user's default quality to the server limit
  const defaultQuality = capScreenShareQuality(
    settings.voice.defaultScreenShareQuality,
    maxQuality,
  );

  const [quality, setQuality] = useState<ScreenShareQuality>(defaultQuality);
  const [loading, setLoading] = useState(false);
  const titleId = useId();

  // Focus trap and Escape key handler
  const modalRef = useFocusTrap<HTMLDivElement>({ isActive: true });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleStartScreenShare = async () => {
    setLoading(true);
    await startScreenShare(quality);
    // Check for error after await - use getState to get latest
    const error = useVoiceStore.getState().screenShareError;
    if (!error) {
      onClose();
    }
    setLoading(false);
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div className={styles.backdrop} onClick={handleBackdropClick}>
      <div
        ref={modalRef}
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            Share Your Screen
          </h2>
          <button
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </svg>
          </button>
        </div>

        <div className={styles.content}>
          <div className={styles.field}>
            <label className={styles.label}>Screen Share Quality</label>
            {isLimited && (
              <p className={styles.qualityLimitNote}>
                Quality limited by server settings
              </p>
            )}
            <div className={styles.qualityOptions}>
              {qualityOptions.map((option) => (
                <button
                  key={option.value}
                  className={`${styles.qualityOption} ${
                    quality === option.value ? styles.qualitySelected : ""
                  }`}
                  onClick={() => setQuality(option.value)}
                >
                  <span className={styles.qualityLabel}>{option.label}</span>
                  <span className={styles.qualityDescription}>
                    {option.description}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {screenShareError && (
            <div className={styles.error}>{screenShareError}</div>
          )}
        </div>

        <div className={styles.footer}>
          <button
            className={styles.cancelButton}
            onClick={onClose}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            className={styles.shareButton}
            onClick={handleStartScreenShare}
            disabled={loading}
          >
            {loading ? "Starting..." : "Share Screen"}
          </button>
        </div>
      </div>
    </div>
  );
}
