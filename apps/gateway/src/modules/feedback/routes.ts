// F031: Feedback Routes
// RESTful API endpoints for bug reports and feature requests

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { authMiddleware } from "../../platform/auth-middleware";
import { globalAdminMiddleware } from "../../platform/global-admin-middleware";
import { rateLimit } from "../../platform/redis";
import {
  createBugReport,
  createFeatureRequest,
  getUserReports,
  getReport,
  listReports,
  updateReport,
  deleteReport,
  getStats,
  getGlobalAdmins,
  addAttachment,
  deleteAttachment,
  exportReports,
} from "./service";
import { uploadFile, deleteFile, getFileUrl } from "../../platform/s3";
import { nanoid } from "nanoid";
import {
  MAX_ATTACHMENTS_PER_REPORT,
  MAX_ATTACHMENT_SIZE,
  ALLOWED_ATTACHMENT_TYPES,
} from "@commune/types/feedback";
import type {
  BugSeverity,
  FeedbackStatus,
  FeedbackType,
} from "@commune/types/feedback";

// ============================================================================
// Validation Schemas
// ============================================================================

const systemInfoSchema = z.object({
  userAgent: z.string().optional(),
  platform: z.string().optional(),
  screenWidth: z.number().optional(),
  screenHeight: z.number().optional(),
  currentUrl: z.string().optional(),
  timestamp: z.string().optional(),
});

const createBugReportSchema = z.object({
  title: z.string().min(5).max(255),
  description: z.string().min(10).max(5000),
  severity: z.enum(["critical", "high", "medium", "low"]),
  stepsToReproduce: z.string().max(5000).optional(),
  expectedBehavior: z.string().max(2000).optional(),
  actualBehavior: z.string().max(2000).optional(),
  systemInfo: systemInfoSchema.optional(),
});

const createFeatureRequestSchema = z.object({
  title: z.string().min(5).max(255),
  description: z.string().min(10).max(5000),
  useCase: z.string().max(2000).optional(),
  prioritySuggestion: z.enum(["critical", "high", "medium", "low"]).optional(),
  systemInfo: systemInfoSchema.optional(),
});

const createFeedbackSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("bug"), ...createBugReportSchema.shape }),
  z.object({ type: z.literal("feature"), ...createFeatureRequestSchema.shape }),
]);

const listQuerySchema = z.object({
  limit: z.coerce.number().max(100).default(20),
  offset: z.coerce.number().default(0),
});

const adminListQuerySchema = z.object({
  type: z.enum(["bug", "feature"]).optional(),
  status: z
    .enum([
      "open",
      "in_review",
      "planned",
      "in_progress",
      "resolved",
      "wont_fix",
    ])
    .optional(),
  severity: z.enum(["critical", "high", "medium", "low"]).optional(),
  assigneeId: z.string().uuid().optional(),
  reporterId: z.string().uuid().optional(),
  search: z.string().optional(),
  limit: z.coerce.number().max(100).default(20),
  offset: z.coerce.number().default(0),
  sortBy: z.enum(["created_at", "updated_at", "status"]).default("created_at"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
});

const updateReportSchema = z.object({
  status: z
    .enum([
      "open",
      "in_review",
      "planned",
      "in_progress",
      "resolved",
      "wont_fix",
    ])
    .optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  adminNotes: z.string().max(5000).optional(),
  resolution: z.string().max(2000).optional(),
});

const exportQuerySchema = z.object({
  format: z.enum(["markdown", "json"]).default("markdown"),
  type: z.enum(["bug", "feature"]).optional(),
  status: z
    .enum([
      "open",
      "in_review",
      "planned",
      "in_progress",
      "resolved",
      "wont_fix",
    ])
    .optional(),
  severity: z.enum(["critical", "high", "medium", "low"]).optional(),
  dateFrom: z.string().optional(),
  dateTo: z.string().optional(),
});

// ============================================================================
// User Routes - Submit and View Own Reports
// ============================================================================

// Apply auth middleware to all routes
const feedbackRoutes = new Hono()
  .use("*", authMiddleware)

  /**
   * Submit a bug report or feature request. Discriminates on body.type.
   * Rate limited to 5 submissions per hour per user.
   * @param {string} body.type - "bug" or "feature" (discriminated union)
   * @param {string} body.title - Report title (5-255 chars)
   * @param {string} body.description - Description (10-5000 chars)
   * @param {string} body.severity - Bug severity: critical | high | medium | low (bug only)
   * @param {string} body.useCase - Use case description (feature only)
   * @param {object} body.systemInfo - Optional browser/system info
   * @returns {201} Created FeedbackReport object
   * @throws {400} DATABASE_ERROR - Failed to create report
   * @throws {429} RATE_LIMITED - Too many submissions
   */
  .post("/", zValidator("json", createFeedbackSchema), async (c) => {
    const userId = c.get("userId") as string;
    const body = c.req.valid("json");

    // Rate limit: 5 submissions per hour
    const limited = await rateLimit(`feedback:submit:${userId}`, 5, 3600);
    if (limited) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Too many submissions. Please try again later.",
        },
        429,
      );
    }

    let result;
    if (body.type === "bug") {
      result = await createBugReport(userId, {
        title: body.title,
        description: body.description,
        severity: body.severity,
        stepsToReproduce: body.stepsToReproduce,
        expectedBehavior: body.expectedBehavior,
        actualBehavior: body.actualBehavior,
        systemInfo: body.systemInfo,
      });
    } else {
      result = await createFeatureRequest(userId, {
        title: body.title,
        description: body.description,
        useCase: body.useCase,
        prioritySuggestion: body.prioritySuggestion,
        systemInfo: body.systemInfo,
      });
    }

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        400,
      );
    }

    return c.json(result.value, 201);
  })

  /**
   * Get the authenticated user's own feedback reports with pagination.
   * @param {number} query.limit - Max reports (default 20, max 100)
   * @param {number} query.offset - Offset for pagination (default 0)
   * @returns {200} { reports: FeedbackReportListItem[], total: number, hasMore: boolean }
   * @throws {400} Failed to fetch reports
   */
  .get("/mine", zValidator("query", listQuerySchema), async (c) => {
    const userId = c.get("userId") as string;
    const { limit, offset } = c.req.valid("query");

    const result = await getUserReports(userId, limit, offset);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        400,
      );
    }

    return c.json(result.value);
  })

  /**
   * Get a specific feedback report by ID. Accessible to the reporter or global admins.
   * Returns full report details including assignee and attachments.
   * @param {string} params.id - The report ID
   * @returns {200} FeedbackReportWithDetails object
   * @throws {403} NOT_AUTHORIZED - Not the reporter and not an admin
   * @throws {404} REPORT_NOT_FOUND - Report does not exist
   */
  .get("/:id", async (c) => {
    const userId = c.get("userId") as string;
    const reportId = c.req.param("id");

    const result = await getReport(userId, reportId);

    if (!result.ok) {
      const status = result.error.code === "REPORT_NOT_FOUND" ? 404 : 403;
      return c.json(
        { code: result.error.code, message: result.error.message },
        status,
      );
    }

    return c.json(result.value);
  })

  /**
   * Upload a file attachment to a feedback report. Rate limited to 20 uploads per hour.
   * Validates file size (max 5MB) and type (PNG, JPG, GIF, WebP, PDF, TXT, Markdown).
   * Uploads to S3 and records in the database. Max 5 attachments per report.
   * @param {string} params.reportId - The report to attach to
   * @param {File} body.file - Multipart file upload
   * @returns {201} FeedbackAttachment with URL
   * @throws {400} INVALID_REQUEST | FILE_TOO_LARGE | INVALID_FILE_TYPE | MAX_ATTACHMENTS_REACHED
   * @throws {403} NOT_AUTHORIZED - Not the reporter and not an admin
   * @throws {404} REPORT_NOT_FOUND - Report does not exist
   * @throws {429} RATE_LIMITED - Too many uploads
   * @throws {500} UPLOAD_FAILED - S3 or processing error
   */
  .post("/:reportId/attachments", async (c) => {
    const userId = c.get("userId") as string;
    const reportId = c.req.param("reportId");

    // Rate limit: 20 uploads per hour
    const limited = await rateLimit(`feedback:upload:${userId}`, 20, 3600);
    if (limited) {
      return c.json(
        {
          code: "RATE_LIMITED",
          message: "Too many uploads. Please try again later.",
        },
        429,
      );
    }

    try {
      // Parse multipart form data
      const formData = await c.req.formData();
      const file = formData.get("file");

      if (!file || !(file instanceof File)) {
        return c.json(
          { code: "INVALID_REQUEST", message: "No file provided" },
          400,
        );
      }

      // Validate file size
      if (file.size > MAX_ATTACHMENT_SIZE) {
        return c.json(
          { code: "FILE_TOO_LARGE", message: "File must be under 5MB" },
          400,
        );
      }

      // Validate file type
      if (!ALLOWED_ATTACHMENT_TYPES.includes(file.type)) {
        return c.json(
          {
            code: "INVALID_FILE_TYPE",
            message:
              "File type not supported. Allowed: PNG, JPG, GIF, WebP, PDF, TXT, Markdown",
          },
          400,
        );
      }

      // Generate S3 key
      const fileId = nanoid();
      const extension = file.name.split(".").pop() || "bin";
      const s3Key = `feedback/${reportId}/${fileId}.${extension}`;

      // Upload to S3
      const buffer = Buffer.from(await file.arrayBuffer());
      await uploadFile(buffer, s3Key, file.type);

      // Get public URL
      const url = getFileUrl(s3Key);

      // Add to database
      const result = await addAttachment(
        userId,
        reportId,
        file.name,
        file.size,
        file.type,
        s3Key,
      );

      if (!result.ok) {
        // Clean up S3 if database insert fails
        await deleteFile(s3Key);
        const status =
          result.error.code === "REPORT_NOT_FOUND"
            ? 404
            : result.error.code === "MAX_ATTACHMENTS_REACHED"
              ? 400
              : 403;
        return c.json(
          { code: result.error.code, message: result.error.message },
          status,
        );
      }

      return c.json({ ...result.value, url }, 201);
    } catch (error) {
      console.error("[feedback-routes] Upload error:", error);
      return c.json(
        { code: "UPLOAD_FAILED", message: "Failed to upload file" },
        500,
      );
    }
  })

  /**
   * Delete a feedback attachment. Only the uploader or a global admin can delete.
   * Removes the record from the database and deletes the S3 object.
   * @param {string} params.attachmentId - The attachment ID
   * @returns {200} { success: true }
   * @throws {403} NOT_AUTHORIZED - Not the uploader and not an admin
   * @throws {404} ATTACHMENT_NOT_FOUND - Attachment does not exist
   */
  .delete("/attachments/:attachmentId", async (c) => {
    const userId = c.get("userId") as string;
    const attachmentId = c.req.param("attachmentId");

    const result = await deleteAttachment(userId, attachmentId);

    if (!result.ok) {
      const status = result.error.code === "ATTACHMENT_NOT_FOUND" ? 404 : 403;
      return c.json(
        { code: result.error.code, message: result.error.message },
        status,
      );
    }

    // Delete from S3
    await deleteFile(result.value.s3Key);

    return c.json({ success: true });
  });

// ============================================================================
// Admin Routes - Manage All Reports
// ============================================================================

// Apply global admin middleware (already includes auth check)
const adminFeedbackRoutes = new Hono()
  .use("*", globalAdminMiddleware)

  /**
   * List all feedback reports with optional filters. Global admin only.
   * Supports filtering by type, status, severity, assignee, reporter, and search.
   * Rate limited to 60 requests per minute.
   * @param {string} query.type - Filter by "bug" or "feature"
   * @param {string} query.status - Filter by status (open, in_review, planned, in_progress, resolved, wont_fix)
   * @param {string} query.severity - Filter by severity (critical, high, medium, low)
   * @param {string} query.assigneeId - Filter by assignee UUID
   * @param {string} query.reporterId - Filter by reporter UUID
   * @param {string} query.search - Full-text search in title and description
   * @param {number} query.limit - Max results (default 20, max 100)
   * @param {number} query.offset - Offset for pagination
   * @param {string} query.sortBy - Sort field: created_at | updated_at | status
   * @param {string} query.sortOrder - Sort direction: asc | desc
   * @returns {200} { reports: FeedbackReportListItem[], total: number, hasMore: boolean }
   * @throws {403} NOT_AUTHORIZED - Not a global admin
   * @throws {429} RATE_LIMITED
   */
  .get("/", zValidator("query", adminListQuerySchema), async (c) => {
    const userId = c.get("userId") as string;
    const filters = c.req.valid("query");

    const limited = await rateLimit(`admin:feedback:list:${userId}`, 60, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await listReports(userId, {
      type: filters.type as FeedbackType,
      status: filters.status as FeedbackStatus,
      severity: filters.severity as BugSeverity,
      assigneeId: filters.assigneeId,
      reporterId: filters.reporterId,
      search: filters.search,
      limit: filters.limit,
      offset: filters.offset,
      sortBy: filters.sortBy,
      sortOrder: filters.sortOrder,
    });

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        403,
      );
    }

    return c.json(result.value);
  })

  /**
   * Get aggregate feedback statistics. Global admin only.
   * Returns counts by type, status, severity, and recent weekly activity.
   * Rate limited to 30 requests per minute.
   * @returns {200} FeedbackStats object
   * @throws {403} NOT_AUTHORIZED - Not a global admin
   * @throws {429} RATE_LIMITED
   */
  .get("/stats", async (c) => {
    const userId = c.get("userId") as string;

    const limited = await rateLimit(`admin:feedback:stats:${userId}`, 30, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await getStats(userId);

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        403,
      );
    }

    return c.json(result.value);
  })

  /**
   * Get list of global admins available for report assignment. Global admin only.
   * Rate limited to 30 requests per minute.
   * @returns {200} { assignees: Array<{id, username, displayName, avatarUrl}> }
   * @throws {429} RATE_LIMITED
   * @throws {500} INTERNAL_ERROR - Failed to fetch assignees
   */
  .get("/assignees", async (c) => {
    const userId = c.get("userId") as string;

    const limited = await rateLimit(
      `admin:feedback:assignees:${userId}`,
      30,
      60,
    );
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    try {
      const admins = await getGlobalAdmins();
      return c.json({ assignees: admins });
    } catch {
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch assignees" },
        500,
      );
    }
  })

  /**
   * Export feedback reports as markdown or JSON file download. Global admin only.
   * Supports filtering by type, status, severity, and date range.
   * Rate limited to 5 exports per minute.
   * @param {string} query.format - Export format: "markdown" or "json" (default "markdown")
   * @param {string} query.type - Filter by "bug" or "feature"
   * @param {string} query.status - Filter by status
   * @param {string} query.severity - Filter by severity
   * @param {string} query.dateFrom - Start date filter
   * @param {string} query.dateTo - End date filter
   * @returns {200} File download (text/markdown or application/json) with Content-Disposition header
   * @throws {403} NOT_AUTHORIZED - Not a global admin
   * @throws {429} RATE_LIMITED
   */
  .get("/export", zValidator("query", exportQuerySchema), async (c) => {
    const userId = c.get("userId") as string;
    const filters = c.req.valid("query");

    const limited = await rateLimit(`admin:feedback:export:${userId}`, 5, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many export requests" },
        429,
      );
    }

    const result = await exportReports(userId, {
      format: filters.format,
      type: filters.type as FeedbackType,
      status: filters.status as FeedbackStatus,
      severity: filters.severity as BugSeverity,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    });

    if (!result.ok) {
      return c.json(
        { code: result.error.code, message: result.error.message },
        403,
      );
    }

    // Set content type and disposition based on format
    const isMarkdown = filters.format === "markdown";
    const filename = `feedback-export-${new Date().toISOString().slice(0, 10)}.${isMarkdown ? "md" : "json"}`;
    const contentType = isMarkdown ? "text/markdown" : "application/json";

    return new Response(result.value, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  })

  /**
   * Get a specific feedback report with full details. Global admin only.
   * Returns report, reporter, assignee, and attachments.
   * @param {string} params.id - The report ID
   * @returns {200} FeedbackReportWithDetails object
   * @throws {403} NOT_AUTHORIZED - Not a global admin or not the reporter
   * @throws {404} REPORT_NOT_FOUND - Report does not exist
   */
  .get("/:id", async (c) => {
    const userId = c.get("userId") as string;
    const reportId = c.req.param("id");

    const result = await getReport(userId, reportId);

    if (!result.ok) {
      const status = result.error.code === "REPORT_NOT_FOUND" ? 404 : 403;
      return c.json(
        { code: result.error.code, message: result.error.message },
        status,
      );
    }

    return c.json(result.value);
  })

  /**
   * Update a feedback report's status, assignee, notes, or resolution. Global admin only.
   * Automatically sets/clears resolvedAt when transitioning to/from resolved/wont_fix.
   * Rate limited to 30 updates per minute.
   * @param {string} params.id - The report ID
   * @param {string} body.status - New status (open, in_review, planned, in_progress, resolved, wont_fix)
   * @param {string|null} body.assigneeId - Assignee user ID, or null to unassign
   * @param {string} body.adminNotes - Admin notes (max 5000 chars)
   * @param {string} body.resolution - Resolution description (max 2000 chars)
   * @returns {200} Updated FeedbackReport object
   * @throws {403} NOT_AUTHORIZED - Not a global admin
   * @throws {404} REPORT_NOT_FOUND - Report does not exist
   * @throws {429} RATE_LIMITED
   */
  .patch("/:id", zValidator("json", updateReportSchema), async (c) => {
    const userId = c.get("userId") as string;
    const reportId = c.req.param("id");
    const body = c.req.valid("json");

    const limited = await rateLimit(`admin:feedback:update:${userId}`, 30, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await updateReport(userId, reportId, {
      status: body.status as FeedbackStatus,
      assigneeId: body.assigneeId,
      adminNotes: body.adminNotes,
      resolution: body.resolution,
    });

    if (!result.ok) {
      const status = result.error.code === "REPORT_NOT_FOUND" ? 404 : 403;
      return c.json(
        { code: result.error.code, message: result.error.message },
        status,
      );
    }

    return c.json(result.value);
  })

  /**
   * Delete a feedback report. Global admin only. Attachments cascade-delete.
   * Rate limited to 10 deletes per minute.
   * @param {string} params.id - The report ID
   * @returns {200} { success: true }
   * @throws {403} NOT_AUTHORIZED - Not a global admin
   * @throws {404} REPORT_NOT_FOUND - Report does not exist
   * @throws {429} RATE_LIMITED
   */
  .delete("/:id", async (c) => {
    const userId = c.get("userId") as string;
    const reportId = c.req.param("id");

    const limited = await rateLimit(`admin:feedback:delete:${userId}`, 10, 60);
    if (limited) {
      return c.json(
        { code: "RATE_LIMITED", message: "Too many requests" },
        429,
      );
    }

    const result = await deleteReport(userId, reportId);

    if (!result.ok) {
      const status = result.error.code === "REPORT_NOT_FOUND" ? 404 : 403;
      return c.json(
        { code: result.error.code, message: result.error.message },
        status,
      );
    }

    return c.json({ success: true });
  });

export { feedbackRoutes, adminFeedbackRoutes };
