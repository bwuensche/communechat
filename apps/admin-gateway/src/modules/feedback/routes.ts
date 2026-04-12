// F031: Admin Feedback Routes (admin-gateway)
// Admin-only feedback management endpoints

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { globalAdminMiddleware } from "../../platform/global-admin-middleware";
import { serviceError, rateLimit } from "@commune/gateway-shared";
import { getLogger } from "@commune/utils/logger";
import {
  getReport,
  listReports,
  updateReport,
  deleteReport,
  getStats,
  getGlobalAdmins,
  exportReports,
  getAttachmentContentInfo,
} from "./service";
import { getFileContent } from "../../platform/s3";
import type {
  BugSeverity,
  FeedbackStatus,
  FeedbackType,
} from "@commune/types/feedback";

const log = getLogger(["commune", "admin-gateway", "feedback"]);

// ============================================================================
// Validation Schemas
// ============================================================================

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
  search: z.string().max(200).optional(),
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
// Admin Feedback Routes
// ============================================================================

const adminFeedbackRoutes = new Hono()
  .use("*", globalAdminMiddleware)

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

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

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

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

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
    } catch (error) {
      log.error("Failed to fetch assignees", { error });
      return c.json(
        { code: "INTERNAL_ERROR", message: "Failed to fetch assignees" },
        500,
      );
    }
  })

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

    if (!result.ok) return serviceError(c, result.error);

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

  .get("/attachments/:attachmentId/content", async (c) => {
    const userId = c.get("userId") as string;
    const attachmentId = c.req.param("attachmentId");

    const result = await getAttachmentContentInfo(userId, attachmentId);
    if (!result.ok) return serviceError(c, result.error);

    const { s3Key, contentType, filename } = result.value;
    const content = await getFileContent(s3Key);
    if (!content) {
      return c.json(
        {
          code: "ATTACHMENT_NOT_FOUND",
          message: "Attachment content not found",
        },
        404,
      );
    }

    return new Response(content, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${filename}"`,
      },
    });
  })

  .get("/:id", async (c) => {
    const userId = c.get("userId") as string;
    const reportId = c.req.param("id");

    const result = await getReport(userId, reportId);

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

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

    if (!result.ok) return serviceError(c, result.error);

    return c.json(result.value);
  })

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

    if (!result.ok) return serviceError(c, result.error);

    return c.json({ success: true });
  });

export { adminFeedbackRoutes };
