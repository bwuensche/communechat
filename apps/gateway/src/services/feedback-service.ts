// F031: Feedback Service
// Business logic for bug reports and feature requests

import {
  db,
  feedbackReports,
  feedbackAttachments,
  users,
  globalAdmins,
} from '@commune/db';
import { eq, and, isNull, desc, asc, count, sql, or, ilike } from 'drizzle-orm';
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
} from '@commune/types/feedback';

// ============================================================================
// Helper Functions
// ============================================================================

/**
 * Create a feedback error
 */
function feedbackError(
  code: FeedbackErrorCode,
  message: string,
  details?: Record<string, unknown>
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
  data: CreateBugReportRequest
): Promise<FeedbackResult<FeedbackReport>> {
  try {
    const [report] = await db
      .insert(feedbackReports)
      .values({
        reporterId,
        type: 'bug',
        status: 'open',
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
    console.error('[feedback-service] Failed to create bug report:', error);
    return {
      ok: false,
      error: feedbackError('DATABASE_ERROR', `Failed to create bug report: ${String(error)}`),
    };
  }
}

/**
 * Create a feature request
 */
export async function createFeatureRequest(
  reporterId: string,
  data: CreateFeatureRequestRequest
): Promise<FeedbackResult<FeedbackReport>> {
  try {
    const [report] = await db
      .insert(feedbackReports)
      .values({
        reporterId,
        type: 'feature',
        status: 'open',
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
    console.error('[feedback-service] Failed to create feature request:', error);
    return {
      ok: false,
      error: feedbackError('DATABASE_ERROR', `Failed to create feature request: ${String(error)}`),
    };
  }
}

/**
 * Get a user's own reports
 */
export async function getUserReports(
  userId: string,
  limit: number = 20,
  offset: number = 0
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
      error: feedbackError('PERMISSION_DENIED', 'Failed to fetch user reports', {
        error: String(error),
      }),
    };
  }
}

/**
 * Get a single report by ID (for the reporter or admin)
 */
export async function getReport(
  userId: string,
  reportId: string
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
        error: feedbackError('REPORT_NOT_FOUND', 'Report not found'),
      };
    }

    // Check permission: reporter or admin
    const isAdmin = await isGlobalAdmin(userId);
    if (result.report.reporterId !== userId && !isAdmin) {
      return {
        ok: false,
        error: feedbackError('NOT_AUTHORIZED', 'Not authorized to view this report'),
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
      error: feedbackError('REPORT_NOT_FOUND', 'Failed to fetch report', {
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
  filters: FeedbackReportFilter = {}
): Promise<FeedbackResult<FeedbackReportListResponse>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError('NOT_AUTHORIZED', 'Not authorized to list all reports'),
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
      sortBy = 'created_at',
      sortOrder = 'desc',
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
          ilike(feedbackReports.description, `%${search}%`)
        )
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Build order by
    const orderByColumn =
      sortBy === 'updated_at'
        ? feedbackReports.updatedAt
        : sortBy === 'status'
          ? feedbackReports.status
          : feedbackReports.createdAt;
    const orderByFn = sortOrder === 'asc' ? asc : desc;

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
    const assigneeIds = [...new Set(reports.map((r) => r.report.assigneeId).filter(Boolean))];
    const assigneeMap = new Map<string, { id: string; username: string; displayName: string | null; avatarUrl: string | null }>();

    if (assigneeIds.length > 0) {
      const assignees = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
        })
        .from(users)
        .where(sql`${users.id} = ANY(${assigneeIds})`);

      for (const assignee of assignees) {
        assigneeMap.set(assignee.id, assignee);
      }
    }

    const reportItems: FeedbackReportListItem[] = reports.map((r) => ({
      ...(r.report as FeedbackReport),
      reporter: r.reporter!,
      assignee: r.report.assigneeId ? assigneeMap.get(r.report.assigneeId) ?? null : null,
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
      error: feedbackError('PERMISSION_DENIED', 'Failed to list reports', {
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
  data: UpdateFeedbackReportRequest
): Promise<FeedbackResult<FeedbackReport>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError('NOT_AUTHORIZED', 'Not authorized to update reports'),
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
        error: feedbackError('REPORT_NOT_FOUND', 'Report not found'),
      };
    }

    // Build update values
    const updateValues: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (data.status !== undefined) {
      updateValues.status = data.status;
      // Set resolvedAt if status is resolved or wont_fix
      if (data.status === 'resolved' || data.status === 'wont_fix') {
        updateValues.resolvedAt = new Date();
      } else if (existing.resolvedAt) {
        // Clear resolvedAt if moving back to non-resolved status
        updateValues.resolvedAt = null;
      }
    }
    if (data.assigneeId !== undefined) updateValues.assigneeId = data.assigneeId;
    if (data.adminNotes !== undefined) updateValues.adminNotes = data.adminNotes;
    if (data.resolution !== undefined) updateValues.resolution = data.resolution;

    const [updated] = await db
      .update(feedbackReports)
      .set(updateValues)
      .where(eq(feedbackReports.id, reportId))
      .returning();

    return { ok: true, value: updated as FeedbackReport };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError('PERMISSION_DENIED', 'Failed to update report', {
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
  reportId: string
): Promise<FeedbackResult<void>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError('NOT_AUTHORIZED', 'Not authorized to delete reports'),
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
        error: feedbackError('REPORT_NOT_FOUND', 'Report not found'),
      };
    }

    // Delete report (attachments will cascade)
    await db.delete(feedbackReports).where(eq(feedbackReports.id, reportId));

    return { ok: true, value: undefined };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError('PERMISSION_DENIED', 'Failed to delete report', {
        error: String(error),
      }),
    };
  }
}

/**
 * Get feedback statistics (admin only)
 */
export async function getStats(adminId: string): Promise<FeedbackResult<FeedbackStats>> {
  const isAdmin = await isGlobalAdmin(adminId);
  if (!isAdmin) {
    return {
      ok: false,
      error: feedbackError('NOT_AUTHORIZED', 'Not authorized to view stats'),
    };
  }

  try {
    const now = new Date();
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Get counts by type
    const [bugCount] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(eq(feedbackReports.type, 'bug'));
    const [featureCount] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(eq(feedbackReports.type, 'feature'));

    // Get counts by status
    const statusCounts = await Promise.all([
      db.select({ count: count() }).from(feedbackReports).where(eq(feedbackReports.status, 'open')),
      db.select({ count: count() }).from(feedbackReports).where(eq(feedbackReports.status, 'in_review')),
      db.select({ count: count() }).from(feedbackReports).where(eq(feedbackReports.status, 'planned')),
      db.select({ count: count() }).from(feedbackReports).where(eq(feedbackReports.status, 'in_progress')),
      db.select({ count: count() }).from(feedbackReports).where(eq(feedbackReports.status, 'resolved')),
      db.select({ count: count() }).from(feedbackReports).where(eq(feedbackReports.status, 'wont_fix')),
    ]);

    // Get counts by severity (bugs only)
    const severityCounts = await Promise.all([
      db.select({ count: count() }).from(feedbackReports).where(and(eq(feedbackReports.type, 'bug'), eq(feedbackReports.severity, 'critical'))),
      db.select({ count: count() }).from(feedbackReports).where(and(eq(feedbackReports.type, 'bug'), eq(feedbackReports.severity, 'high'))),
      db.select({ count: count() }).from(feedbackReports).where(and(eq(feedbackReports.type, 'bug'), eq(feedbackReports.severity, 'medium'))),
      db.select({ count: count() }).from(feedbackReports).where(and(eq(feedbackReports.type, 'bug'), eq(feedbackReports.severity, 'low'))),
      db.select({ count: count() }).from(feedbackReports).where(and(eq(feedbackReports.type, 'bug'), isNull(feedbackReports.severity))),
    ]);

    // Get recent activity
    const [submittedThisWeek] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(sql`${feedbackReports.createdAt} >= ${weekAgo}`);

    const [resolvedThisWeek] = await db
      .select({ count: count() })
      .from(feedbackReports)
      .where(sql`${feedbackReports.resolvedAt} >= ${weekAgo}`);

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
      error: feedbackError('PERMISSION_DENIED', 'Failed to get stats', {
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
  s3Key: string
): Promise<FeedbackResult<FeedbackAttachment>> {
  try {
    // Check report exists and user is the reporter or admin
    const report = await db.query.feedbackReports.findFirst({
      where: eq(feedbackReports.id, reportId),
    });

    if (!report) {
      return {
        ok: false,
        error: feedbackError('REPORT_NOT_FOUND', 'Report not found'),
      };
    }

    const isAdmin = await isGlobalAdmin(userId);
    if (report.reporterId !== userId && !isAdmin) {
      return {
        ok: false,
        error: feedbackError('NOT_AUTHORIZED', 'Not authorized to add attachments to this report'),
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
        error: feedbackError('MAX_ATTACHMENTS_REACHED', 'Maximum of 5 attachments per report'),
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
      error: feedbackError('PERMISSION_DENIED', 'Failed to add attachment', {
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
  attachmentId: string
): Promise<FeedbackResult<{ s3Key: string }>> {
  try {
    const attachment = await db.query.feedbackAttachments.findFirst({
      where: eq(feedbackAttachments.id, attachmentId),
    });

    if (!attachment) {
      return {
        ok: false,
        error: feedbackError('ATTACHMENT_NOT_FOUND', 'Attachment not found'),
      };
    }

    // Check permission: uploader or admin
    const isAdmin = await isGlobalAdmin(userId);
    if (attachment.uploaderId !== userId && !isAdmin) {
      return {
        ok: false,
        error: feedbackError('NOT_AUTHORIZED', 'Not authorized to delete this attachment'),
      };
    }

    // Delete from database
    await db.delete(feedbackAttachments).where(eq(feedbackAttachments.id, attachmentId));

    // Return s3Key for caller to delete from S3
    return { ok: true, value: { s3Key: attachment.s3Key } };
  } catch (error) {
    return {
      ok: false,
      error: feedbackError('PERMISSION_DENIED', 'Failed to delete attachment', {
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
async function getAttachmentCounts(reportIds: string[]): Promise<Map<string, number>> {
  if (reportIds.length === 0) return new Map();

  const counts = await db
    .select({
      reportId: feedbackAttachments.reportId,
      count: count(),
    })
    .from(feedbackAttachments)
    .where(sql`${feedbackAttachments.reportId} = ANY(${reportIds})`)
    .groupBy(feedbackAttachments.reportId);

  return new Map(counts.map((c) => [c.reportId, c.count]));
}

/**
 * Get list of global admins for assignee dropdown
 */
export async function getGlobalAdmins(): Promise<
  Array<{ id: string; username: string; displayName: string | null; avatarUrl: string | null }>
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
