// F031: Export Reports Modal Component
// Modal for exporting feedback reports with filters

import { useState, useEffect } from "react";
import { getCsrfToken, CSRF_HEADER_NAME } from "../../../lib/api";
import {
  FEEDBACK_STATUS_LABELS,
  BUG_SEVERITY_LABELS,
  FEEDBACK_TYPE_LABELS,
} from "@commune/types/feedback";
import type {
  FeedbackType,
  FeedbackStatus,
  BugSeverity,
} from "@commune/types/feedback";
import styles from "./ExportReportsModal.module.css";

interface ExportReportsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type ExportFormat = "markdown" | "json";

export function ExportReportsModal({
  isOpen,
  onClose,
}: ExportReportsModalProps) {
  const [format, setFormat] = useState<ExportFormat>("markdown");
  const [type, setType] = useState<FeedbackType | "">("");
  const [status, setStatus] = useState<FeedbackStatus | "">("");
  const [severity, setSeverity] = useState<BugSeverity | "">("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setFormat("markdown");
      setType("");
      setStatus("");
      setSeverity("");
      setDateFrom("");
      setDateTo("");
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleExport = async () => {
    setExporting(true);
    setError(null);

    try {
      const params = new URLSearchParams();
      params.set("format", format);
      if (type) params.set("type", type);
      if (status) params.set("status", status);
      if (severity) params.set("severity", severity);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);

      const res = await fetch(
        `/api/v1/admin/feedback/export?${params.toString()}`,
        {
          credentials: "include",
        },
      );

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.message || "Export failed");
      }

      // Get filename from Content-Disposition header or create default
      const contentDisposition = res.headers.get("Content-Disposition");
      let filename = `feedback-export-${new Date().toISOString().slice(0, 10)}.${format === "markdown" ? "md" : "json"}`;
      if (contentDisposition) {
        const match = contentDisposition.match(/filename="(.+)"/);
        if (match && match[1]) {
          filename = match[1];
        }
      }

      // Download the file
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
      >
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

        <h2 id="export-title" className={styles.title}>
          Export Reports
        </h2>
        <p className={styles.subtitle}>
          Download feedback reports in Markdown or JSON format.
        </p>

        {/* Format Toggle */}
        <div className={styles.formatToggle}>
          <button
            type="button"
            className={`${styles.formatButton} ${format === "markdown" ? styles.activeFormat : ""}`}
            onClick={() => setFormat("markdown")}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
              <polyline points="10 9 9 9 8 9" />
            </svg>
            Markdown
            <span className={styles.formatHint}>Claude Code optimized</span>
          </button>
          <button
            type="button"
            className={`${styles.formatButton} ${format === "json" ? styles.activeFormat : ""}`}
            onClick={() => setFormat("json")}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <polyline points="16 18 22 12 16 6" />
              <polyline points="8 6 2 12 8 18" />
            </svg>
            JSON
            <span className={styles.formatHint}>Machine readable</span>
          </button>
        </div>

        {/* Filters */}
        <div className={styles.filters}>
          <div className={styles.filterRow}>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as FeedbackType | "")}
                className={styles.filterSelect}
              >
                <option value="">All Types</option>
                {Object.entries(FEEDBACK_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Status</label>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as FeedbackStatus | "")
                }
                className={styles.filterSelect}
              >
                <option value="">All Statuses</option>
                {Object.entries(FEEDBACK_STATUS_LABELS).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Severity</label>
              <select
                value={severity}
                onChange={(e) =>
                  setSeverity(e.target.value as BugSeverity | "")
                }
                className={styles.filterSelect}
              >
                <option value="">All Severities</option>
                {Object.entries(BUG_SEVERITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={styles.filterRow}>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>From Date</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className={styles.filterInput}
              />
            </div>

            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>To Date</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className={styles.filterInput}
              />
            </div>
          </div>
        </div>

        {error && <p className={styles.error}>{error}</p>}

        <div className={styles.actions}>
          <button
            type="button"
            onClick={onClose}
            className={styles.cancelButton}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={exporting}
            className={styles.exportButton}
          >
            {exporting ? "Exporting..." : "Download Export"}
          </button>
        </div>
      </div>
    </div>
  );
}
