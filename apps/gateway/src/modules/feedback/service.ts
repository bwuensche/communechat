// F031: Feedback Service
// Business logic for bug reports and feature requests

import {
  db,
  feedbackReports,
  feedbackAttachments,
  users,
  globalAdmins,
} from "@commune/db";
import {
  eq,
  and,
  isNull,
  desc,
  asc,
  count,
  sql,
  or,
  ilike,
  gte,
  inArray,
} from "drizzle-orm";
import type {
  FeedbackResult,
  FeedbackError,
  FeedbackErrorCode,
  FeedbackReport,
  FeedbackAttachment,
  FeedbackReportWithDetails,
  FeedbackReportListItem,
  FeedbackReportListResponse,
  FeedbackStats,
  FeedbackType,
  FeedbackStatus,
  BugSeverity,
  FeedbackSystemInfo,
  CreateBugReportRequest,
  CreateFeatureRequestRequest,
  UpdateFeedbackReportRequest,
  FeedbackReportFilter,
} from "@commune/types/feedback";

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Create a feedback error
 */
function feedbackError(
  code: FeedbackErrorCode,
  message: string,
  details?: Record<string, unknown>,
): FeedbackError {
  return { code, message, details };
}

/**
 * Check if a user is a global admin
 */
async function isGlobalAdmin(userId: string): Promise<boolean> {
  const admin = await db.query.globalAdmins.findFirst({
    where: and(eq(globalAdmins.userId, userId), isNull(globalAdmins.revokedAt)),
  });
  return !!admin;
}

// ============================================================================
// User Functions - Create and View Own Reports
// ============================================================================

/**
 * Create a bug report
 */
export async function createBugReport(
  reporterId: string,
  data: CreateBugReportRequest,
): Promise<FeedbackResult<FeedbackReport>> {
  try {
    const [report] = await db
      .insert(feedbackReports)
      .values({
        reporterId,
        type: "bug",
        status: "open",
        title: data.title,
        description: data.description,
        severity: data.severity,
        stepsToReproduce: data.stepsToReproduce ?? null,
        expectedBehavior: data.expectedBehavior ?? null,
        actualBehavior: data.actualBehavior ?? null,
        systemInfo: data.systemInfo ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    return { ok: true, value: report as FeedbackReport };
  } catch (error) {
    console.error("[feedback-service] Failed to create bug report:", error);
    return {
      ok: false,
      error: feedbackError(
        "DATABASE_ERROR",
        `Failed to create bug report: ${String(error)}`,
      ),
    };
  }
}

/**
 * Create a feature request
 */
export async function createFeatureRequest(
  reporterId: string,
  data: CreateFeatureRequestRequest,
): Promise<FeedbackResult<FeedbackReport>> {
  try {
    const [report] = await db
      .insert(feedbackReports)
      .values({
        reporterId,
        type: "feature",
        status: "open",
        title: data.title,
        description: data.description,
        useCase: data.useCase ?? null,
        prioritySuggestion: data.prioritySuggestion ?? null,
        systemInfo: data.systemInfo ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning();

    return { ok: true, value: report as FeedbackReport };
  } catch (error) {
    console.error(
      "[feedback-service] Failed to create feature request:",
      error,
    );
    return {
      ok: false,
      error: feedbackError(
        "DATABASE_ERROR",
        `Failed to create feature request: ${String(error)}`,
      ),
    };
  }
}

/**
 * Get a user's own reports
 */
export async function getUserReports(
  userId: string,
  limit: number = 20,
  offset: number = 0,
): Promise<FeedbackResult<FeedbackReportListResponse>> {
  try {
    const reports = await db
      .select({
        report: feedbackReports,
        reporter: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(feedbackReports)
      .leftJoin(users, eq(feedbackReports.reporterId, users.id))
      .where(eq(feedbackReports.reporterId, userId))
      .orderBy(desc(feedbackReports.createdAt))
      .limit(limit)
      .offset(offset);

    const [countResult] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(eq(feedbackReports.reporterId, userId));

    const total = countResult?.count ?? 0;

    // Get attachment counts for each report
    const reportIds = reports.map((r) => r.report.id);
    const attachmentCounts = await getAttachmentCounts(reportIds);

    const reportItems: FeedbackReportListItem[] = reports.map((r) => ({
      ...(r.report as FeedbackReport),
      reporter: r.reporter!,
      assignee: null,
      attachmentCount: attachmentCounts.get(r.report.id) ?? 0,
    }));

    return {
      ok: true,
      value: {
        reports: reportItems,
        total,
        hasMore: offset + limit < total,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError(
        "PERMISSION_DENIED",
        "Failed to fetch user reports",
        {
          error: String(error),
        },
      ),
    };
  }
}

/**
 * Get a single report by ID (for the reporter or admin)
 */
export async function getReport(
  userId: string,
  reportId: string,
): Promise<FeedbackResult<FeedbackReportWithDetails>> {
  try {
    const [result] = await db
      .select({
        report: feedbackReports,
        reporter: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(feedbackReports)
      .leftJoin(users, eq(feedbackReports.reporterId, users.id))
      .where(eq(feedbackReports.id, reportId));

    if (!result) {
      return {
        ok: false,
        error: feedbackError("REPORT_NOT_FOUND", "Report not found"),
      };
    }

    // Check permission: reporter or admin
    const isAdmin = await isGlobalAdmin(userId);
    if (result.report.reporterId !== userId && !isAdmin) {
      return {
        ok: false,
        error: feedbackError(
          "NOT_AUTHORIZED",
          "Not authorized to view this report",
        ),
      };
    }

    // Get assignee if set
    let assignee = null;
    if (result.report.assigneeId) {
      const [assigneeResult] = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(eq(users.id, result.report.assigneeId));
      assignee = assigneeResult ?? null;
    }

    // Get attachments
    const attachments = await db
      .select()
      .from(feedbackAttachments)
      .where(eq(feedbackAttachments.reportId, reportId))
      .orderBy(asc(feedbackAttachments.createdAt));

    const reportWithDetails: FeedbackReportWithDetails = {
      ...(result.report as FeedbackReport),
      reporter: result.reporter!,
      assignee,
      attachments: attachments as FeedbackAttachment[],
    };

    return { ok: true, value: reportWithDetails };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("REPORT_NOT_FOUND", "Failed to fetch report", {
        error: String(error),
      }),
    };
  }
}

// ============================================================================
// Admin Functions - View All and Manage Reports
// ============================================================================

/**
 * List all reports with filters (admin only)
 */
export async function listReports(
  adminId: string,
  filters: FeedbackReportFilter = {},
): Promise<FeedbackResult<FeedbackReportListResponse>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError(
        "NOT_AUTHORIZED",
        "Not authorized to list all reports",
      ),
    };
  }

  try {
    const {
      type,
      status,
      severity,
      assigneeId,
      reporterId,
      search,
      limit = 20,
      offset = 0,
      sortBy = "created_at",
      sortOrder = "desc",
    } = filters;

    // Build conditions
    const conditions = [];
    if (type) conditions.push(eq(feedbackReports.type, type));
    if (status) conditions.push(eq(feedbackReports.status, status));
    if (severity) conditions.push(eq(feedbackReports.severity, severity));
    if (assigneeId) conditions.push(eq(feedbackReports.assigneeId, assigneeId));
    if (reporterId) conditions.push(eq(feedbackReports.reporterId, reporterId));
    if (search) {
      conditions.push(
        or(
          ilike(feedbackReports.title, `%${search}%`),
          ilike(feedbackReports.description, `%${search}%`),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Build order by
    const orderByColumn =
      sortBy === "updated_at"
        ? feedbackReports.updatedAt
        : sortBy === "status"
          ? feedbackReports.status
          : feedbackReports.createdAt;
    const orderByFn = sortOrder === "asc" ? asc : desc;

    // Get reports with reporter info
    const reports = await db
      .select({
        report: feedbackReports,
        reporter: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(feedbackReports)
      .leftJoin(users, eq(feedbackReports.reporterId, users.id))
      .where(whereClause)
      .orderBy(orderByFn(orderByColumn))
      .limit(limit)
      .offset(offset);

    // Get total count
    const [countResult] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    // Get attachment counts
    const reportIds = reports.map((r) => r.report.id);
    const attachmentCounts = await getAttachmentCounts(reportIds);

    // Get assignees for reports that have them
    const assigneeIds = [
      ...new Set(reports.map((r) => r.report.assigneeId).filter(Boolean)),
    ];
    const assigneeMap = new Map<
      string,
      {
        id: string;
        username: string;
        displayName: string | null;
        avatarUrl: string | null;
      }
    >();

    if (assigneeIds.length > 0) {
      const assignees = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(inArray(users.id, assigneeIds as string[]));

      for (const assignee of assignees) {
        assigneeMap.set(assignee.id, assignee);
      }
    }

    const reportItems: FeedbackReportListItem[] = reports.map((r) => ({
      ...(r.report as FeedbackReport),
      reporter: r.reporter!,
      assignee: r.report.assigneeId
        ? (assigneeMap.get(r.report.assigneeId) ?? null)
        : null,
      attachmentCount: attachmentCounts.get(r.report.id) ?? 0,
    }));

    return {
      ok: true,
      value: {
        reports: reportItems,
        total,
        hasMore: offset + limit < total,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("PERMISSION_DENIED", "Failed to list reports", {
        error: String(error),
      }),
    };
  }
}

/**
 * Update a report (admin only)
 */
export async function updateReport(
  adminId: string,
  reportId: string,
  data: UpdateFeedbackReportRequest,
): Promise<FeedbackResult<FeedbackReport>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError(
        "NOT_AUTHORIZED",
        "Not authorized to update reports",
      ),
    };
  }

  try {
    // Check report exists
    const existing = await db.query.feedbackReports.findFirst({
      where: eq(feedbackReports.id, reportId),
    });

    if (!existing) {
      return {
        ok: false,
        error: feedbackError("REPORT_NOT_FOUND", "Report not found"),
      };
    }

    // Build update values
    const updateValues: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (data.status !== undefined) {
      updateValues.status = data.status;
      // Set resolvedAt if status is resolved or wont_fix
      if (data.status === "resolved" || data.status === "wont_fix") {
        updateValues.resolvedAt = new Date();
      } else if (existing.resolvedAt) {
        // Clear resolvedAt if moving back to non-resolved status
        updateValues.resolvedAt = null;
      }
    }
    if (data.assigneeId !== undefined)
      updateValues.assigneeId = data.assigneeId;
    if (data.adminNotes !== undefined)
      updateValues.adminNotes = data.adminNotes;
    if (data.resolution !== undefined)
      updateValues.resolution = data.resolution;

    const [updated] = await db
      .update(feedbackReports)
      .set(updateValues)
      .where(eq(feedbackReports.id, reportId))
      .returning();

    return { ok: true, value: updated as FeedbackReport };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("PERMISSION_DENIED", "Failed to update report", {
        error: String(error),
      }),
    };
  }
}

/**
 * Delete a report (admin only)
 */
export async function deleteReport(
  adminId: string,
  reportId: string,
): Promise<FeedbackResult<void>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError(
        "NOT_AUTHORIZED",
        "Not authorized to delete reports",
      ),
    };
  }

  try {
    // Check report exists
    const existing = await db.query.feedbackReports.findFirst({
      where: eq(feedbackReports.id, reportId),
    });

    if (!existing) {
      return {
        ok: false,
        error: feedbackError("REPORT_NOT_FOUND", "Report not found"),
      };
    }

    // Delete report (attachments will cascade)
    await db.delete(feedbackReports).where(eq(feedbackReports.id, reportId));

    return { ok: true, value: undefined };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("PERMISSION_DENIED", "Failed to delete report", {
        error: String(error),
      }),
    };
  }
}

/**
 * Get feedback statistics (admin only)
 */
export async function getStats(
  adminId: string,
): Promise<FeedbackResult<FeedbackStats>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError("NOT_AUTHORIZED", "Not authorized to view stats"),
    };
  }

  try {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Get counts by type
    const [bugCount] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(eq(feedbackReports.type, "bug"));
    const [featureCount] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(eq(feedbackReports.type, "feature"));

    // Get counts by status
    const statusCounts = await Promise.all([
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(eq(feedbackReports.status, "open")),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(eq(feedbackReports.status, "in_review")),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(eq(feedbackReports.status, "planned")),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(eq(feedbackReports.status, "in_progress")),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(eq(feedbackReports.status, "resolved")),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(eq(feedbackReports.status, "wont_fix")),
    ]);

    // Get counts by severity (bugs only)
    const severityCounts = await Promise.all([
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(
          and(
            eq(feedbackReports.type, "bug"),
            eq(feedbackReports.severity, "critical"),
          ),
        ),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(
          and(
            eq(feedbackReports.type, "bug"),
            eq(feedbackReports.severity, "high"),
          ),
        ),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(
          and(
            eq(feedbackReports.type, "bug"),
            eq(feedbackReports.severity, "medium"),
          ),
        ),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(
          and(
            eq(feedbackReports.type, "bug"),
            eq(feedbackReports.severity, "low"),
          ),
        ),
      db
        .select({ count: count() })
        .from(feedbackReports)
        .where(
          and(
            eq(feedbackReports.type, "bug"),
            isNull(feedbackReports.severity),
          ),
        ),
    ]);

    // Get recent activity
    const [submittedThisWeek] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(gte(feedbackReports.createdAt, weekAgo));

    const [resolvedThisWeek] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(gte(feedbackReports.resolvedAt, weekAgo));

    const total = (bugCount?.count ?? 0) + (featureCount?.count ?? 0);

    const stats: FeedbackStats = {
      total,
      byType: {
        bug: bugCount?.count ?? 0,
        feature: featureCount?.count ?? 0,
      },
      byStatus: {
        open: statusCounts[0]?.[0]?.count ?? 0,
        in_review: statusCounts[1]?.[0]?.count ?? 0,
        planned: statusCounts[2]?.[0]?.count ?? 0,
        in_progress: statusCounts[3]?.[0]?.count ?? 0,
        resolved: statusCounts[4]?.[0]?.count ?? 0,
        wont_fix: statusCounts[5]?.[0]?.count ?? 0,
      },
      bySeverity: {
        critical: severityCounts[0]?.[0]?.count ?? 0,
        high: severityCounts[1]?.[0]?.count ?? 0,
        medium: severityCounts[2]?.[0]?.count ?? 0,
        low: severityCounts[3]?.[0]?.count ?? 0,
        unset: severityCounts[4]?.[0]?.count ?? 0,
      },
      recentActivity: {
        submittedThisWeek: submittedThisWeek?.count ?? 0,
        resolvedThisWeek: resolvedThisWeek?.count ?? 0,
      },
    };

    return { ok: true, value: stats };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("PERMISSION_DENIED", "Failed to get stats", {
        error: String(error),
      }),
    };
  }
}

// ============================================================================
// Attachment Functions
// ============================================================================

/**
 * Add an attachment to a report
 */
export async function addAttachment(
  userId: string,
  reportId: string,
  filename: string,
  size: number,
  contentType: string,
  s3Key: string,
): Promise<FeedbackResult<FeedbackAttachment>> {
  try {
    // Check report exists and user is the reporter or admin
    const report = await db.query.feedbackReports.findFirst({
      where: eq(feedbackReports.id, reportId),
    });

    if (!report) {
      return {
        ok: false,
        error: feedbackError("REPORT_NOT_FOUND", "Report not found"),
      };
    }

    const isAdmin = await isGlobalAdmin(userId);
    if (report.reporterId !== userId && !isAdmin) {
      return {
        ok: false,
        error: feedbackError(
          "NOT_AUTHORIZED",
          "Not authorized to add attachments to this report",
        ),
      };
    }

    // Check attachment count limit
    const [existingCount] = await db
      .select({ count: count() })
      .from(feedbackAttachments)
      .where(eq(feedbackAttachments.reportId, reportId));

    if ((existingCount?.count ?? 0) >= 5) {
      return {
        ok: false,
        error: feedbackError(
          "MAX_ATTACHMENTS_REACHED",
          "Maximum of 5 attachments per report",
        ),
      };
    }

    const [attachment] = await db
      .insert(feedbackAttachments)
      .values({
        reportId,
        uploaderId: userId,
        filename,
        size,
        contentType,
        s3Key,
        createdAt: new Date(),
      })
      .returning();

    return { ok: true, value: attachment as FeedbackAttachment };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("PERMISSION_DENIED", "Failed to add attachment", {
        error: String(error),
      }),
    };
  }
}

/**
 * Delete an attachment
 */
export async function deleteAttachment(
  userId: string,
  attachmentId: string,
): Promise<FeedbackResult<{ s3Key: string }>> {
  try {
    const attachment = await db.query.feedbackAttachments.findFirst({
      where: eq(feedbackAttachments.id, attachmentId),
    });

    if (!attachment) {
      return {
        ok: false,
        error: feedbackError("ATTACHMENT_NOT_FOUND", "Attachment not found"),
      };
    }

    // Check permission: uploader or admin
    const isAdmin = await isGlobalAdmin(userId);
    if (attachment.uploaderId !== userId && !isAdmin) {
      return {
        ok: false,
        error: feedbackError(
          "NOT_AUTHORIZED",
          "Not authorized to delete this attachment",
        ),
      };
    }

    // Delete from database
    await db
      .delete(feedbackAttachments)
      .where(eq(feedbackAttachments.id, attachmentId));

    // Return s3Key for caller to delete from S3
    return { ok: true, value: { s3Key: attachment.s3Key } };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("PERMISSION_DENIED", "Failed to delete attachment", {
        error: String(error),
      }),
    };
  }
}

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Get attachment counts for multiple reports
 */
async function getAttachmentCounts(
  reportIds: string[],
): Promise<Map<string, number>> {
  if (reportIds.length === 0) return new Map();

  const counts = await db
    .select({
      reportId: feedbackAttachments.reportId,
      count: count(),
    })
    .from(feedbackAttachments)
    .where(inArray(feedbackAttachments.reportId, reportIds))
    .groupBy(feedbackAttachments.reportId);

  return new Map(counts.map((c) => [c.reportId, c.count]));
}

/**
 * Get list of global admins for assignee dropdown
 */
export async function getGlobalAdmins(): Promise<
  Array<{
    id: string;
    username: string;
    displayName: string | null;
    avatarUrl: string | null;
  }>
> {
  const admins = await db
    .select({
      id: users.id,
      username: users.username,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
    })
    .from(globalAdmins)
    .innerJoin(users, eq(globalAdmins.userId, users.id))
    .where(isNull(globalAdmins.revokedAt));

  return admins;
}

// ============================================================================
// Export Functions
// ============================================================================

interface ExportFilters {
  format: "markdown" | "json";
  type?: FeedbackType;
  status?: FeedbackStatus;
  severity?: BugSeverity;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * Export feedback reports (admin only)
 * Returns markdown or JSON formatted string
 */
export async function exportReports(
  adminId: string,
  filters: ExportFilters,
): Promise<FeedbackResult<string>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError(
        "NOT_AUTHORIZED",
        "Not authorized to export reports",
      ),
    };
  }

  try {
    // Build conditions
    const conditions = [];
    if (filters.type) conditions.push(eq(feedbackReports.type, filters.type));
    if (filters.status)
      conditions.push(eq(feedbackReports.status, filters.status));
    if (filters.severity)
      conditions.push(eq(feedbackReports.severity, filters.severity));
    if (filters.dateFrom) {
      conditions.push(
        gte(feedbackReports.createdAt, new Date(filters.dateFrom)),
      );
    }
    if (filters.dateTo) {
      const dateTo = new Date(filters.dateTo);
      dateTo.setHours(23, 59, 59, 999);
      conditions.push(sql`${feedbackReports.createdAt} <= ${dateTo}`);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Get reports with reporter info
    const reports = await db
      .select({
        report: feedbackReports,
        reporter: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
        },
      })
      .from(feedbackReports)
      .leftJoin(users, eq(feedbackReports.reporterId, users.id))
      .where(whereClause)
      .orderBy(desc(feedbackReports.createdAt));

    // Get all attachments for these reports
    const reportIds = reports.map((r) => r.report.id);
    const attachments =
      reportIds.length > 0
        ? await db
            .select()
            .from(feedbackAttachments)
            .where(inArray(feedbackAttachments.reportId, reportIds))
        : [];

    // Group attachments by report ID
    const attachmentsByReport = new Map<string, typeof attachments>();
    for (const attachment of attachments) {
      const existing = attachmentsByReport.get(attachment.reportId) || [];
      existing.push(attachment);
      attachmentsByReport.set(attachment.reportId, existing);
    }

    // Generate output
    if (filters.format === "json") {
      return {
        ok: true,
        value: JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            totalReports: reports.length,
            filters: {
              type: filters.type || "all",
              status: filters.status || "all",
              severity: filters.severity || "all",
              dateFrom: filters.dateFrom || null,
              dateTo: filters.dateTo || null,
            },
            reports: reports.map((r) => ({
              ...r.report,
              reporter: r.reporter,
              attachments: attachmentsByReport.get(r.report.id) || [],
            })),
          },
          null,
          2,
        ),
      };
    }

    // Markdown format (Claude Code optimized)
    const lines: string[] = [];
    lines.push("# Feedback Reports Export");
    lines.push("");
    lines.push(`**Generated:** ${new Date().toISOString()}`);
    lines.push(`**Total Reports:** ${reports.length}`);
    lines.push("");
    lines.push("## Filters Applied");
    lines.push(`- Type: ${filters.type || "All"}`);
    lines.push(`- Status: ${filters.status || "All"}`);
    lines.push(`- Severity: ${filters.severity || "All"}`);
    if (filters.dateFrom) lines.push(`- From: ${filters.dateFrom}`);
    if (filters.dateTo) lines.push(`- To: ${filters.dateTo}`);
    lines.push("");
    lines.push("---");
    lines.push("");

    for (const { report, reporter } of reports) {
      const typeLabel = report.type === "bug" ? "BUG" : "FEATURE";
      lines.push(`## [${typeLabel}] ${report.title}`);
      lines.push("");
      lines.push(`**ID:** \`${report.id}\``);
      lines.push(`**Status:** ${report.status}`);
      if (report.severity) lines.push(`**Severity:** ${report.severity}`);
      lines.push(
        `**Reporter:** ${reporter?.displayName || reporter?.username || "Unknown"}`,
      );
      lines.push(`**Created:** ${new Date(report.createdAt).toISOString()}`);
      if (report.resolvedAt) {
        lines.push(
          `**Resolved:** ${new Date(report.resolvedAt).toISOString()}`,
        );
      }
      lines.push("");

      lines.push("### Description");
      lines.push("");
      lines.push(report.description);
      lines.push("");

      if (report.type === "bug" && report.stepsToReproduce) {
        lines.push("### Steps to Reproduce");
        lines.push("");
        lines.push("```");
        lines.push(report.stepsToReproduce);
        lines.push("```");
        lines.push("");
      }

      if (report.expectedBehavior || report.actualBehavior) {
        if (report.expectedBehavior) {
          lines.push("### Expected Behavior");
          lines.push("");
          lines.push(report.expectedBehavior);
          lines.push("");
        }
        if (report.actualBehavior) {
          lines.push("### Actual Behavior");
          lines.push("");
          lines.push(report.actualBehavior);
          lines.push("");
        }
      }

      if (report.type === "feature" && report.useCase) {
        lines.push("### Use Case");
        lines.push("");
        lines.push(report.useCase);
        lines.push("");
      }

      if (report.systemInfo) {
        const info = report.systemInfo as FeedbackSystemInfo;
        lines.push("### System Info");
        lines.push("");
        if (info.platform) lines.push(`- Platform: ${info.platform}`);
        if (info.screenWidth && info.screenHeight) {
          lines.push(`- Screen: ${info.screenWidth}x${info.screenHeight}`);
        }
        if (info.currentUrl) lines.push(`- URL: ${info.currentUrl}`);
        lines.push("");
      }

      const reportAttachments = attachmentsByReport.get(report.id) || [];
      if (reportAttachments.length > 0) {
        lines.push("### Attachments");
        lines.push("");
        for (const attachment of reportAttachments) {
          const sizeKb = Math.round(attachment.size / 1024);
          lines.push(`- ${attachment.filename} (${sizeKb}KB)`);
        }
        lines.push("");
      }

      if (report.adminNotes) {
        lines.push("### Admin Notes");
        lines.push("");
        lines.push(report.adminNotes);
        lines.push("");
      }

      if (report.resolution) {
        lines.push("### Resolution");
        lines.push("");
        lines.push(report.resolution);
        lines.push("");
      }

      lines.push("---");
      lines.push("");
    }

    return { ok: true, value: lines.join("\n") };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError("DATABASE_ERROR", "Failed to export reports", {
        error: String(error),
      }),
    };
  }
}
