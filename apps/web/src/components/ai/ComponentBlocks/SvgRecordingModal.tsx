import { useState, useRef, useEffect, useCallback } from "react";
import { useSvgRecorder } from "./useSvgRecorder";
import { sanitizeSVG } from "../../../lib/sanitize";
import styles from "./ComponentBlocks.module.css";

interface SvgRecordingModalProps {
  isOpen: boolean;
  svgContent: string;
  onClose: () => void;
  onShare?: (blob: Blob, filename: string) => void;
}

const DURATION_OPTIONS = [
  { label: "3s", value: 3 },
  { label: "5s", value: 5 },
  { label: "10s", value: 10 },
];

export function SvgRecordingModal({
  isOpen,
  svgContent,
  onClose,
  onShare,
}: SvgRecordingModalProps) {
  const [duration, setDuration] = useState(5);
  const previewRef = useRef<HTMLDivElement>(null);
  const {
    isRecording,
    progress,
    blob,
    error,
    startRecording,
    stopRecording,
    reset,
  } = useSvgRecorder();

  // Inject sanitized SVG into preview
  useEffect(() => {
    if (!isOpen || !previewRef.current) return;
    previewRef.current.innerHTML = sanitizeSVG(svgContent);
  }, [isOpen, svgContent]);

  // Reset state when modal opens
  useEffect(() => {
    if (isOpen) reset();
  }, [isOpen, reset]);

  const handleRecord = useCallback(() => {
    const svgEl = previewRef.current?.querySelector("svg");
    if (!svgEl) return;
    startRecording(svgEl, { duration });
  }, [duration, startRecording]);

  const handleDownload = useCallback(() => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `svg-recording-${Date.now()}.webm`;
    a.click();
    URL.revokeObjectURL(url);
  }, [blob]);

  const handleShare = useCallback(() => {
    if (!blob || !onShare) return;
    onShare(blob, `svg-recording-${Date.now()}.webm`);
  }, [blob, onShare]);

  const handleClose = useCallback(() => {
    if (isRecording) stopRecording();
    onClose();
  }, [isRecording, stopRecording, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className={styles.recordingOverlay}
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="recording-modal-title"
    >
      <div
        className={styles.recordingModal}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.recordingHeader}>
          <h3 id="recording-modal-title" className={styles.recordingTitle}>
            Record Animation
          </h3>
          <button
            className={styles.recordingCloseButton}
            onClick={handleClose}
            type="button"
            aria-label="Close recording modal"
          >
            ✕
          </button>
        </div>

        {/* SVG Preview */}
        <div ref={previewRef} className={styles.recordingPreview} />

        {/* Duration selector */}
        {!isRecording && !blob && (
          <div className={styles.recordingControls}>
            <span className={styles.recordingLabel}>Duration</span>
            <div
              className={styles.recordingDurationButtons}
              role="group"
              aria-label="Recording duration"
            >
              {DURATION_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`${styles.recordingDurationButton} ${
                    duration === opt.value
                      ? styles.recordingDurationButtonActive
                      : ""
                  }`}
                  onClick={() => setDuration(opt.value)}
                  aria-pressed={duration === opt.value}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Progress bar */}
        {isRecording && (
          <div className={styles.recordingProgress}>
            <div
              className={styles.recordingProgressBar}
              role="progressbar"
              aria-valuenow={Math.round(progress * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={styles.recordingProgressFill}
                style={{ width: `${progress * 100}%` }}
              />
            </div>
            <span className={styles.recordingProgressText}>
              {Math.round(progress * duration)}s / {duration}s
            </span>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className={styles.recordingError} role="alert">
            {error}
          </div>
        )}

        {/* Actions */}
        <div className={styles.recordingActions}>
          {!isRecording && !blob && (
            <button
              type="button"
              className={styles.recordingRecordButton}
              onClick={handleRecord}
            >
              ● Record
            </button>
          )}
          {isRecording && (
            <button
              type="button"
              className={styles.recordingStopButton}
              onClick={stopRecording}
            >
              ■ Stop
            </button>
          )}
          {blob && (
            <>
              <button
                type="button"
                className={styles.recordingDownloadButton}
                onClick={handleDownload}
              >
                Download WebM
              </button>
              {onShare && (
                <button
                  type="button"
                  className={styles.recordingShareButton}
                  onClick={handleShare}
                >
                  Share in Channel
                </button>
              )}
              <button
                type="button"
                className={styles.recordingRetryButton}
                onClick={reset}
              >
                Re-record
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
