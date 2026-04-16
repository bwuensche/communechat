// F031: Feedback Modal Component
// Modal for submitting bug reports and feature requests

import { useState, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { useFeedbackStore } from "../../../stores/feedback";
import { useFocusTrap } from "../../../hooks/useFocusTrap";
import { FeedbackAttachmentUploader } from "./FeedbackAttachmentUploader";
import type { BugSeverity } from "@commune/types/feedback";
import styles from "./FeedbackModal.module.css";

export function FeedbackModal() {
  const {
    isModalOpen,
    modalType,
    submitting,
    submitError,
    submitSuccess,
    closeModal,
    setModalType,
    submitBugReport,
    submitFeatureRequest,
    clearSubmitState,
  } = useFeedbackStore(
    useShallow((s) => ({
      isModalOpen: s.isModalOpen,
      modalType: s.modalType,
      submitting: s.submitting,
      submitError: s.submitError,
      submitSuccess: s.submitSuccess,
      closeModal: s.closeModal,
      setModalType: s.setModalType,
      submitBugReport: s.submitBugReport,
      submitFeatureRequest: s.submitFeatureRequest,
      clearSubmitState: s.clearSubmitState,
    })),
  );

  // Bug report fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState<BugSeverity>("medium");
  const [stepsToReproduce, setStepsToReproduce] = useState("");
  const [expectedBehavior, setExpectedBehavior] = useState("");
  const [actualBehavior, setActualBehavior] = useState("");

  // Feature request fields
  const [useCase, setUseCase] = useState("");
  const [prioritySuggestion, setPrioritySuggestion] = useState<
    BugSeverity | ""
  >("");

  // Focus trap for accessibility
  const focusTrapRef = useFocusTrap<HTMLDivElement>({
    isActive: isModalOpen,
    restoreFocus: true,
  });

  // Reset form when modal closes
  useEffect(() => {
    if (!isModalOpen) {
      setTitle("");
      setDescription("");
      setSeverity("medium");
      setStepsToReproduce("");
      setExpectedBehavior("");
      setActualBehavior("");
      setUseCase("");
      setPrioritySuggestion("");
    }
  }, [isModalOpen]);

  // Handle keyboard escape
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isModalOpen) {
        handleClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isModalOpen]);

  if (!isModalOpen) return null;

  const handleClose = () => {
    clearSubmitState();
    closeModal();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      if (modalType === "bug") {
        await submitBugReport({
          title,
          description,
          severity,
          stepsToReproduce: stepsToReproduce || undefined,
          expectedBehavior: expectedBehavior || undefined,
          actualBehavior: actualBehavior || undefined,
        });
      } else {
        await submitFeatureRequest({
          title,
          description,
          useCase: useCase || undefined,
          prioritySuggestion: prioritySuggestion || undefined,
        });
      }
    } catch {
      // Error handled by store
    }
  };

  const isFormValid =
    title.trim().length >= 5 && description.trim().length >= 10;

  // Success state
  if (submitSuccess) {
    return (
      <div className={styles.overlay}>
        <div
          ref={focusTrapRef}
          className={styles.modal}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="feedback-title"
        >
          <div className={styles.successState}>
            <div className={styles.successIcon}>
              <svg
                width="48"
                height="48"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M9 12l2 2 4-4" />
              </svg>
            </div>
            <h2 className={styles.successTitle}>Thank You!</h2>
            <p className={styles.successMessage}>
              Your {modalType === "bug" ? "bug report" : "feature request"} has
              been submitted successfully. We appreciate your feedback!
            </p>
            <button onClick={handleClose} className={styles.submitButton}>
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.overlay}>
      <div
        ref={focusTrapRef}
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="feedback-title"
      >
        <button
          className={styles.closeButton}
          onClick={handleClose}
          aria-label="Close"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>

        <h2 id="feedback-title" className={styles.title}>
          Send Feedback
        </h2>
        <p className={styles.subtitle}>
          Help us improve by reporting bugs or suggesting new features.
        </p>

        {/* Type Toggle */}
        <div className={styles.typeToggle}>
          <button
            type="button"
            className={`${styles.toggleButton} ${modalType === "bug" ? styles.activeToggle : ""} ${styles.bugToggle}`}
            onClick={() => setModalType("bug")}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            Bug Report
          </button>
          <button
            type="button"
            className={`${styles.toggleButton} ${modalType === "feature" ? styles.activeToggle : ""} ${styles.featureToggle}`}
            onClick={() => setModalType("feature")}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            Feature Request
          </button>
        </div>

        <form onSubmit={handleSubmit} className={styles.form}>
          {/* Title - Common */}
          <label className={styles.label}>
            <span className={styles.labelText}>Title *</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                modalType === "bug"
                  ? "Brief description of the bug"
                  : "Your feature idea"
              }
              maxLength={255}
              required
              className={styles.input}
            />
            <span className={styles.hint}>{title.length}/255</span>
          </label>

          {/* Description - Common */}
          <label className={styles.label}>
            <span className={styles.labelText}>Description *</span>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                modalType === "bug"
                  ? "Describe what happened and when it occurred..."
                  : "Describe your idea in detail..."
              }
              maxLength={5000}
              required
              className={styles.textarea}
              rows={4}
            />
            <span className={styles.hint}>{description.length}/5000</span>
          </label>

          {/* Bug-specific fields */}
          {modalType === "bug" && (
            <>
              <label className={styles.label}>
                <span className={styles.labelText}>Severity *</span>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as BugSeverity)}
                  className={styles.select}
                >
                  <option value="low">
                    Low - Minor issue, workaround exists
                  </option>
                  <option value="medium">Medium - Affects functionality</option>
                  <option value="high">
                    High - Significantly impacts usage
                  </option>
                  <option value="critical">
                    Critical - Blocks essential functionality
                  </option>
                </select>
              </label>

              <label className={styles.label}>
                <span className={styles.labelText}>Steps to Reproduce</span>
                <textarea
                  value={stepsToReproduce}
                  onChange={(e) => setStepsToReproduce(e.target.value)}
                  placeholder="1. Go to...&#10;2. Click on...&#10;3. See error..."
                  maxLength={5000}
                  className={styles.textarea}
                  rows={3}
                />
              </label>

              <div className={styles.splitFields}>
                <label className={styles.label}>
                  <span className={styles.labelText}>Expected Behavior</span>
                  <textarea
                    value={expectedBehavior}
                    onChange={(e) => setExpectedBehavior(e.target.value)}
                    placeholder="What should happen?"
                    maxLength={2000}
                    className={styles.textarea}
                    rows={2}
                  />
                </label>
                <label className={styles.label}>
                  <span className={styles.labelText}>Actual Behavior</span>
                  <textarea
                    value={actualBehavior}
                    onChange={(e) => setActualBehavior(e.target.value)}
                    placeholder="What actually happens?"
                    maxLength={2000}
                    className={styles.textarea}
                    rows={2}
                  />
                </label>
              </div>
            </>
          )}

          {/* Feature-specific fields */}
          {modalType === "feature" && (
            <>
              <label className={styles.label}>
                <span className={styles.labelText}>Use Case</span>
                <textarea
                  value={useCase}
                  onChange={(e) => setUseCase(e.target.value)}
                  placeholder="Describe a scenario where this feature would be helpful..."
                  maxLength={2000}
                  className={styles.textarea}
                  rows={3}
                />
              </label>

              <label className={styles.label}>
                <span className={styles.labelText}>Priority Suggestion</span>
                <select
                  value={prioritySuggestion}
                  onChange={(e) =>
                    setPrioritySuggestion(e.target.value as BugSeverity | "")
                  }
                  className={styles.select}
                >
                  <option value="">No preference</option>
                  <option value="low">Nice to have</option>
                  <option value="medium">Would improve experience</option>
                  <option value="high">Important for productivity</option>
                  <option value="critical">Essential functionality</option>
                </select>
              </label>
            </>
          )}

          {/* Attachments */}
          <div className={styles.attachmentSection}>
            <span className={styles.labelText}>Attachments (optional)</span>
            <FeedbackAttachmentUploader />
          </div>

          {submitError && <p className={styles.error}>{submitError}</p>}

          <div className={styles.actions}>
            <button
              type="button"
              onClick={handleClose}
              className={styles.cancelButton}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !isFormValid}
              className={styles.submitButton}
            >
              {submitting ? "Submitting..." : "Submit Feedback"}
            </button>
          </div>
        </form>

        <p className={styles.footerNote}>
          System info will be captured automatically to help diagnose issues.
        </p>
      </div>
    </div>
  );
}
