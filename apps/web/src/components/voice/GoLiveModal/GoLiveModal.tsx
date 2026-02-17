// Go Live modal component (F014)

import { useState } from "react";
import { useStreamStore } from "../../../stores/stream";
import type { StreamQuality } from "@commune/types";
import styles from "./GoLiveModal.module.css";

interface GoLiveModalProps {
  channelId: string;
  onClose: () => void;
}

const QUALITY_OPTIONS: {
  value: StreamQuality;
  label: string;
  description: string;
}[] = [
  { value: "720p30", label: "720p 30fps", description: "Lower bandwidth" },
  { value: "1080p30", label: "1080p 30fps", description: "Balanced quality" },
  { value: "1080p60", label: "1080p 60fps", description: "High quality" },
  { value: "1440p30", label: "1440p 30fps", description: "Higher resolution" },
  { value: "1440p60", label: "1440p 60fps", description: "Best quality" },
];

export function GoLiveModal({ channelId, onClose }: GoLiveModalProps) {
  const { startStream, loading, error } = useStreamStore();
  const [title, setTitle] = useState("");
  const [quality, setQuality] = useState<StreamQuality>("1080p30");

  const handleStartStream = async () => {
    await startStream(channelId, title || undefined, quality);
    if (!error) {
      onClose();
    }
  };

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  return (
    <div className={styles.backdrop} onClick={handleBackdropClick}>
      <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className={styles.header}>
          <h2 className={styles.title}>Go Live</h2>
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
            <label className={styles.label} htmlFor="stream-title">
              Stream Title (optional)
            </label>
            <input
              id="stream-title"
              className={styles.input}
              type="text"
              placeholder="What are you streaming?"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={100}
            />
          </div>

          <div className={styles.field}>
            <label className={styles.label}>Stream Quality</label>
            <div className={styles.qualityOptions}>
              {QUALITY_OPTIONS.map((option) => (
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

          {error && <div className={styles.error}>{error}</div>}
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
            className={styles.goLiveButton}
            onClick={handleStartStream}
            disabled={loading}
          >
            {loading ? "Starting..." : "Go Live"}
          </button>
        </div>
      </div>
    </div>
  );
}
