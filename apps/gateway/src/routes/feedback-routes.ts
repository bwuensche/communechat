// F031: Feedback Routes
// RESTful API endpoints for bug reports and feature requests

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth-middleware";
import { globalAdminMiddleware } from "../middleware/global-admin-middleware";
import { rateLimit } from "../lib/redis";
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
} from "../services/feedback-service";
import { uploadFile, deleteFile, getFileUrl } from "../lib/s3";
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

const feedbackRoutes = new Hono();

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
feedbackRoutes.use("*", authMiddleware);

// POST /api/v1/feedback - Submit a bug report or feature request
feedbackRoutes.post(
  "/",
  zValidator("json", createFeedbackSchema),
  async (c) => {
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
  },
);

// GET /api/v1/feedback/mine - Get user's own reports
feedbackRoutes.get("/mine", zValidator("query", listQuerySchema), async (c) => {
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
});

// GET /api/v1/feedback/:id - Get a specific report
feedbackRoutes.get("/:id", async (c) => {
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
});

// POST /api/v1/feedback/:reportId/attachments - Upload attachment
feedbackRoutes.post("/:reportId/attachments", async (c) => {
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
});

// DELETE /api/v1/feedback/attachments/:attachmentId - Delete attachment
feedbackRoutes.delete("/attachments/:attachmentId", async (c) => {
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

// Create a separate router for admin routes
const adminFeedbackRoutes = new Hono();

// Apply global admin middleware (already includes auth check)
adminFeedbackRoutes.use("*", globalAdminMiddleware);

// GET /api/v1/admin/feedback - List all reports with filters
adminFeedbackRoutes.get(
  "/",
  zValidator("query", adminListQuerySchema),
  async (c) => {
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
  },
);

// GET /api/v1/admin/feedback/stats - Get feedback statistics
adminFeedbackRoutes.get("/stats", async (c) => {
  const userId = c.get("userId") as string;

  const limited = await rateLimit(`admin:feedback:stats:${userId}`, 30, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
  }

  const result = await getStats(userId);

  if (!result.ok) {
    return c.json(
      { code: result.error.code, message: result.error.message },
      403,
    );
  }

  return c.json(result.value);
});

// GET /api/v1/admin/feedback/assignees - Get list of admins for assignment
adminFeedbackRoutes.get("/assignees", async (c) => {
  const userId = c.get("userId") as string;

  const limited = await rateLimit(`admin:feedback:assignees:${userId}`, 30, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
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
});

// GET /api/v1/admin/feedback/export - Export reports
adminFeedbackRoutes.get(
  "/export",
  zValidator("query", exportQuerySchema),
  async (c) => {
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
  },
);

// GET /api/v1/admin/feedback/:id - Get report details
adminFeedbackRoutes.get("/:id", async (c) => {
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
});

// PATCH /api/v1/admin/feedback/:id - Update report status, assignee, notes
adminFeedbackRoutes.patch(
  "/:id",
  zValidator("json", updateReportSchema),
  async (c) => {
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
  },
);

// DELETE /api/v1/admin/feedback/:id - Delete a report
adminFeedbackRoutes.delete("/:id", async (c) => {
  const userId = c.get("userId") as string;
  const reportId = c.req.param("id");

  const limited = await rateLimit(`admin:feedback:delete:${userId}`, 10, 60);
  if (limited) {
    return c.json({ code: "RATE_LIMITED", message: "Too many requests" }, 429);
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
