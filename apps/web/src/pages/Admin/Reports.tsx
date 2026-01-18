// F031: Admin Reports Page
// Dashboard for managing bug reports and feature requests

import { useEffect, useState } from "react";
import { useAdminFeedbackStore } from "../../stores/adminFeedback";
import { AdminLayout } from "../../components/Admin/AdminLayout";
import { ReportDetailSlideOver } from "../../components/Admin/ReportDetailSlideOver";
import { ExportReportsModal } from "../../components/Admin/ExportReportsModal";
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
import styles from "../../components/Admin/Admin.module.css";
import reportStyles from "./Reports.module.css";

export function AdminReports() {
  const {
    reports,
    reportsTotal,
    reportsLoading,
    reportsError,
    stats,
    statsLoading,
    typeFilter,
    statusFilter,
    severityFilter,
    searchQuery,
    page,
    pageSize,
    selectedReport,
    fetchReports,
    fetchStats,
    fetchAssignees,
    fetchReport,
    setTypeFilter,
    setStatusFilter,
    setSeverityFilter,
    setSearchQuery,
    setPage,
    clearSelectedReport,
  } = useAdminFeedbackStore();

  const [searchInput, setSearchInput] = useState("");
  const [showExportModal, setShowExportModal] = useState(false);

  // Load initial data
  useEffect(() => {
    fetchStats();
    fetchReports();
    fetchAssignees();
  }, []);

  // Debounced search
  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchInput !== searchQuery) {
        setSearchQuery(searchInput);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const handleReportClick = (reportId: string) => {
    fetchReport(reportId);
  };

  const totalPages = Math.ceil(reportsTotal / pageSize);

  return (
    <AdminLayout>
      <div>
        {/* Header */}
        <div className={reportStyles.header}>
          <div className={reportStyles.headerContent}>
            <h1 className={reportStyles.title}>Feedback Reports</h1>
            <p className={reportStyles.subtitle}>
              Manage bug reports and feature requests from users
            </p>
          </div>
          <button
            className={reportStyles.exportButton}
            onClick={() => setShowExportModal(true)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            Export
          </button>
        </div>

        {/* Stats Cards */}
        {!statsLoading && stats && (
          <div className={styles.statGrid}>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>Open Bugs</div>
              <div className={`${styles.statValue} ${reportStyles.bugValue}`}>
                {stats.byStatus.open > 0 ? stats.byType.bug : 0}
              </div>
              <div className={styles.statChange}>
                {stats.bySeverity.critical} critical
              </div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>Feature Requests</div>
              <div
                className={`${styles.statValue} ${reportStyles.featureValue}`}
              >
                {stats.byType.feature}
              </div>
              <div className={styles.statChange}>
                {stats.byStatus.planned} planned
              </div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>In Progress</div>
              <div className={styles.statValue}>
                {stats.byStatus.in_review + stats.byStatus.in_progress}
              </div>
              <div className={styles.statChange}>
                {stats.byStatus.in_review} in review
              </div>
            </div>
            <div className={styles.statCard}>
              <div className={styles.statLabel}>Resolved This Week</div>
              <div
                className={`${styles.statValue} ${reportStyles.successValue}`}
              >
                {stats.recentActivity.resolvedThisWeek}
              </div>
              <div className={styles.statChange}>
                {stats.recentActivity.submittedThisWeek} new submissions
              </div>
            </div>
          </div>
        )}

        {/* Filters */}
        <div className={reportStyles.filterBar}>
          <div className={reportStyles.filterGroup}>
            <input
              type="text"
              placeholder="Search reports..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className={reportStyles.searchInput}
            />
          </div>

          <div className={reportStyles.filterGroup}>
            <select
              value={typeFilter ?? ""}
              onChange={(e) =>
                setTypeFilter((e.target.value as FeedbackType) || null)
              }
              className={reportStyles.filterSelect}
            >
              <option value="">All Types</option>
              <option value="bug">Bug Reports</option>
              <option value="feature">Feature Requests</option>
            </select>

            <select
              value={statusFilter ?? ""}
              onChange={(e) =>
                setStatusFilter((e.target.value as FeedbackStatus) || null)
              }
              className={reportStyles.filterSelect}
            >
              <option value="">All Statuses</option>
              {Object.entries(FEEDBACK_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>

            <select
              value={severityFilter ?? ""}
              onChange={(e) =>
                setSeverityFilter((e.target.value as BugSeverity) || null)
              }
              className={reportStyles.filterSelect}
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

        {/* Reports Table */}
        {reportsLoading && reports.length === 0 ? (
          <div className={styles.loading}>
            <div className={styles.spinner} />
            Loading reports...
          </div>
        ) : reportsError ? (
          <div className={styles.error}>{reportsError}</div>
        ) : reports.length === 0 ? (
          <div className={styles.empty}>
            No reports found matching your filters.
          </div>
        ) : (
          <>
            <div className={styles.tableContainer}>
              <div
                className={`${styles.tableHeader} ${reportStyles.tableHeader}`}
              >
                <div>Type</div>
                <div>Title</div>
                <div>Status</div>
                <div>Severity</div>
                <div>Reporter</div>
                <div>Created</div>
              </div>
              {reports.map((report) => (
                <div
                  key={report.id}
                  className={`${styles.tableRow} ${reportStyles.tableRow}`}
                  onClick={() => handleReportClick(report.id)}
                >
                  <div className={styles.tableCell}>
                    <span
                      className={`${reportStyles.typeBadge} ${reportStyles[report.type]}`}
                    >
                      {FEEDBACK_TYPE_LABELS[report.type]}
                    </span>
                  </div>
                  <div
                    className={`${styles.tableCell} ${reportStyles.titleCell}`}
                  >
                    {report.title}
                  </div>
                  <div className={styles.tableCell}>
                    <span
                      className={`${reportStyles.statusBadge} ${reportStyles[`status-${report.status}`]}`}
                    >
                      {FEEDBACK_STATUS_LABELS[report.status]}
                    </span>
                  </div>
                  <div className={styles.tableCell}>
                    {report.severity ? (
                      <span
                        className={`${reportStyles.severityBadge} ${reportStyles[`severity-${report.severity}`]}`}
                      >
                        {BUG_SEVERITY_LABELS[report.severity]}
                      </span>
                    ) : (
                      <span className={reportStyles.naSeverity}>-</span>
                    )}
                  </div>
                  <div className={styles.tableCell}>
                    {report.reporter?.displayName || report.reporter?.username}
                  </div>
                  <div
                    className={`${styles.tableCell} ${styles.tableCellMono}`}
                  >
                    {new Date(report.createdAt).toLocaleDateString()}
                  </div>
                </div>
              ))}
            </div>

            {/* Pagination */}
            <div className={reportStyles.pagination}>
              <span className={reportStyles.pageInfo}>
                Showing {page * pageSize + 1} -{" "}
                {Math.min((page + 1) * pageSize, reportsTotal)} of{" "}
                {reportsTotal}
              </span>
              <div className={reportStyles.pageButtons}>
                <button
                  onClick={() => setPage(page - 1)}
                  disabled={page === 0}
                  className={reportStyles.pageButton}
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage(page + 1)}
                  disabled={page >= totalPages - 1}
                  className={reportStyles.pageButton}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}

        {/* Report Detail Slide-Over */}
        <ReportDetailSlideOver
          isOpen={!!selectedReport}
          onClose={clearSelectedReport}
        />

        {/* Export Modal */}
        <ExportReportsModal
          isOpen={showExportModal}
          onClose={() => setShowExportModal(false)}
        />
      </div>
    </AdminLayout>
  );
}
