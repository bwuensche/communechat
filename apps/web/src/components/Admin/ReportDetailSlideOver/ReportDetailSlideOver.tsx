// F031: Report Detail Slide-Over Component
// Slide-over panel for viewing and managing feedback report details

import { useState, useEffect } from "react";
import { useAdminFeedbackStore } from "../../../stores/adminFeedback";
import { FeedbackAttachmentItem } from "./FeedbackAttachmentItem";
import {
  FEEDBACK_STATUS_LABELS,
  BUG_SEVERITY_LABELS,
  FEEDBACK_TYPE_LABELS,
} from "@commune/types/feedback";
import type { FeedbackStatus } from "@commune/types/feedback";
import styles from "./ReportDetailSlideOver.module.css";

interface ReportDetailSlideOverProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ReportDetailSlideOver({
  isOpen,
  onClose,
}: ReportDetailSlideOverProps) {
  const {
    selectedReport,
    selectedReportLoading,
    selectedReportError,
    assignees,
    updating,
    updateError,
    updateReport,
    deleteReport,
    clearUpdateError,
  } = useAdminFeedbackStore();

  const [status, setStatus] = useState<FeedbackStatus>("open");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [adminNotes, setAdminNotes] = useState("");
  const [resolution, setResolution] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // Sync form state when selectedReport changes
  useEffect(() => {
    if (selectedReport) {
      setStatus(selectedReport.status);
      setAssigneeId(selectedReport.assigneeId);
      setAdminNotes(selectedReport.adminNotes || "");
      setResolution(selectedReport.resolution || "");
    }
  }, [selectedReport]);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleSave = async () => {
    if (!selectedReport) return;

    try {
      await updateReport(selectedReport.id, {
        status,
        assigneeId,
        adminNotes: adminNotes || undefined,
        resolution: resolution || undefined,
      });
      onClose();
    } catch {
      // Error handled by store
    }
  };

  const handleDelete = async () => {
    if (!selectedReport) return;

    try {
      await deleteReport(selectedReport.id);
      setShowDeleteConfirm(false);
      onClose();
    } catch {
      // Error handled by store
    }
  };

  const hasChanges =
    selectedReport &&
    (status !== selectedReport.status ||
      assigneeId !== selectedReport.assigneeId ||
      adminNotes !== (selectedReport.adminNotes || "") ||
      resolution !== (selectedReport.resolution || ""));

  return (
    <>
      {/* Overlay */}
      <div className={styles.overlay} onClick={onClose} />

      {/* Slide-over panel */}
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className={styles.header}>
          <button
            className={styles.closeButton}
            onClick={onClose}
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
          <h2 className={styles.title}>Report Details</h2>
        </div>

        {/* Content */}
        <div className={styles.content}>
          {selectedReportLoading ? (
            <div className={styles.loading}>Loading report details...</div>
          ) : selectedReportError ? (
            <div className={styles.error}>{selectedReportError}</div>
          ) : selectedReport ? (
            <>
              {/* Type and Status Badges */}
              <div className={styles.badgeRow}>
                <span
                  className={`${styles.typeBadge} ${styles[selectedReport.type]}`}
                >
                  {FEEDBACK_TYPE_LABELS[selectedReport.type]}
                </span>
                {selectedReport.severity && (
                  <span
                    className={`${styles.severityBadge} ${styles[`severity-${selectedReport.severity}`]}`}
                  >
                    {BUG_SEVERITY_LABELS[selectedReport.severity]}
                  </span>
                )}
              </div>

              {/* Title */}
              <h3 className={styles.reportTitle}>{selectedReport.title}</h3>

              {/* Reporter Info */}
              <div className={styles.metaRow}>
                <span className={styles.metaLabel}>Submitted by</span>
                <span className={styles.metaValue}>
                  {selectedReport.reporter?.displayName ||
                    selectedReport.reporter?.username}
                </span>
                <span className={styles.metaDate}>
                  {new Date(selectedReport.createdAt).toLocaleString()}
                </span>
              </div>

              {/* Description */}
              <div className={styles.section}>
                <h4 className={styles.sectionTitle}>Description</h4>
                <p className={styles.description}>
                  {selectedReport.description}
                </p>
              </div>

              {/* Bug-specific fields */}
              {selectedReport.type === "bug" && (
                <>
                  {selectedReport.stepsToReproduce && (
                    <div className={styles.section}>
                      <h4 className={styles.sectionTitle}>
                        Steps to Reproduce
                      </h4>
                      <pre className={styles.preformatted}>
                        {selectedReport.stepsToReproduce}
                      </pre>
                    </div>
                  )}
                  {(selectedReport.expectedBehavior ||
                    selectedReport.actualBehavior) && (
                    <div className={styles.behaviorGrid}>
                      {selectedReport.expectedBehavior && (
                        <div className={styles.section}>
                          <h4 className={styles.sectionTitle}>
                            Expected Behavior
                          </h4>
                          <p className={styles.description}>
                            {selectedReport.expectedBehavior}
                          </p>
                        </div>
                      )}
                      {selectedReport.actualBehavior && (
                        <div className={styles.section}>
                          <h4 className={styles.sectionTitle}>
                            Actual Behavior
                          </h4>
                          <p className={styles.description}>
                            {selectedReport.actualBehavior}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Feature-specific fields */}
              {selectedReport.type === "feature" && selectedReport.useCase && (
                <div className={styles.section}>
                  <h4 className={styles.sectionTitle}>Use Case</h4>
                  <p className={styles.description}>{selectedReport.useCase}</p>
                </div>
              )}

              {/* System Info */}
              {selectedReport.systemInfo && (
                <div className={styles.section}>
                  <h4 className={styles.sectionTitle}>System Info</h4>
                  <div className={styles.systemInfo}>
                    {selectedReport.systemInfo.platform && (
                      <div className={styles.systemInfoItem}>
                        <span className={styles.systemInfoLabel}>
                          Platform:
                        </span>
                        <span>{selectedReport.systemInfo.platform}</span>
                      </div>
                    )}
                    {selectedReport.systemInfo.screenWidth &&
                      selectedReport.systemInfo.screenHeight && (
                        <div className={styles.systemInfoItem}>
                          <span className={styles.systemInfoLabel}>
                            Screen:
                          </span>
                          <span>
                            {selectedReport.systemInfo.screenWidth}x
                            {selectedReport.systemInfo.screenHeight}
                          </span>
                        </div>
                      )}
                    {selectedReport.systemInfo.currentUrl && (
                      <div className={styles.systemInfoItem}>
                        <span className={styles.systemInfoLabel}>URL:</span>
                        <span className={styles.systemInfoUrl}>
                          {selectedReport.systemInfo.currentUrl}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Attachments */}
              {selectedReport.attachments &&
                selectedReport.attachments.length > 0 && (
                  <div className={styles.section}>
                    <h4 className={styles.sectionTitle}>
                      Attachments ({selectedReport.attachments.length})
                    </h4>
                    <div className={styles.attachmentsList}>
                      {selectedReport.attachments.map((attachment) => (
                        <FeedbackAttachmentItem
                          key={attachment.id}
                          attachment={attachment}
                        />
                      ))}
                    </div>
                  </div>
                )}

              {/* Admin Section */}
              <div className={styles.adminSection}>
                <h4 className={styles.adminSectionTitle}>Admin Actions</h4>

                {/* Status */}
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Status</label>
                  <select
                    value={status}
                    onChange={(e) =>
                      setStatus(e.target.value as FeedbackStatus)
                    }
                    className={styles.formSelect}
                  >
                    {Object.entries(FEEDBACK_STATUS_LABELS).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                {/* Assignee */}
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Assignee</label>
                  <select
                    value={assigneeId || ""}
                    onChange={(e) => setAssigneeId(e.target.value || null)}
                    className={styles.formSelect}
                  >
                    <option value="">Unassigned</option>
                    {assignees.map((admin) => (
                      <option key={admin.id} value={admin.id}>
                        {admin.displayName || admin.username}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Admin Notes */}
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Admin Notes</label>
                  <textarea
                    value={adminNotes}
                    onChange={(e) => setAdminNotes(e.target.value)}
                    placeholder="Internal notes (not visible to reporter)"
                    className={styles.formTextarea}
                    rows={3}
                  />
                </div>

                {/* Resolution */}
                <div className={styles.formGroup}>
                  <label className={styles.formLabel}>Resolution</label>
                  <textarea
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                    placeholder="Resolution notes (e.g., fixed in v1.2.3)"
                    className={styles.formTextarea}
                    rows={2}
                  />
                </div>

                {updateError && (
                  <div className={styles.error}>
                    {updateError}
                    <button
                      onClick={clearUpdateError}
                      className={styles.dismissError}
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        {selectedReport && (
          <div className={styles.footer}>
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className={styles.deleteButton}
              disabled={updating}
            >
              Delete
            </button>
            <div className={styles.footerActions}>
              <button onClick={onClose} className={styles.cancelButton}>
                Close
              </button>
              <button
                onClick={handleSave}
                disabled={updating || !hasChanges}
                className={styles.saveButton}
              >
                {updating ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className={styles.modalOverlay}>
          <div className={styles.modal} onClick={(e) => e.stopPropagation()}>
            <h3 className={styles.modalTitle}>Delete Report?</h3>
            <p className={styles.modalDescription}>
              This will permanently delete this report and all its attachments.
              This action cannot be undone.
            </p>
            <div className={styles.modalActions}>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className={styles.cancelButton}
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={updating}
                className={styles.confirmDeleteButton}
              >
                {updating ? "Deleting..." : "Delete Report"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
