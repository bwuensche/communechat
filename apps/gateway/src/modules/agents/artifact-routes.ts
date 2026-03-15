// F045d/F051: Artifact Routes
// RESTful API endpoints for artifacts (user + agent)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware } from "../../platform/auth-middleware";
import {
  checkUploadArtifactsPermission,
  checkViewArtifactsPermission,
  checkManageArtifactsPermission,
  checkChannelUploadArtifacts,
  checkChannelViewArtifacts,
} from "../../platform/permissions";
import { serviceError } from "../../platform/route-helpers";
import * as artifactService from "./artifact-service";

// ============================================================================
// Validation Schemas
// ============================================================================

const createArtifactSchema = z.object({
  serverId: z.string().uuid(),
  channelId: z.string().uuid().optional(),
  type: z.enum(["html", "markdown", "json", "image", "text"]),
  title: z.string().min(1).max(255),
  summary: z.string().max(500).optional(),
  content: z.string().min(1),
  metadata: z.record(z.unknown()).optional(),
});

const updateArtifactSchema = z.object({
  title: z.string().min(1).max(255).optional(),
  summary: z.string().max(500).optional(),
  content: z.string().min(1).optional(),
  metadata: z.record(z.unknown()).optional(),
  pinned: z.boolean().optional(),
});

const listArtifactsSchema = z.object({
  serverId: z.string().uuid(),
  authorId: z.string().uuid().optional(),
  channelId: z.string().uuid().optional(),
  type: z.enum(["html", "markdown", "json", "image", "text"]).optional(),
  search: z.string().max(200).optional(),
  limit: z.coerce.number().min(1).max(100).default(20).optional(),
  before: z.string().optional(),
});

// ============================================================================
// Routes
// ============================================================================

export const artifactRoutes = new Hono()
  /**
   * Create a new artifact. Requires UPLOAD_ARTIFACTS permission.
   */
  .post(
    "/artifacts",
    authMiddleware,
    zValidator("json", createArtifactSchema),
    async (c) => {
      const userId = c.get("userId")!;
      const body = c.req.valid("json");

      // F051: Permission check — channel-level if channelId provided, else server-level
      const permCheck = body.channelId
        ? await checkChannelUploadArtifacts(userId, body.channelId)
        : await checkUploadArtifactsPermission(userId, body.serverId);
      if (!permCheck.ok) return serviceError(c, permCheck.error);

      const result = await artifactService.createArtifact(userId, body);
      if (!result.ok) return serviceError(c, result.error);
      return c.json(result, 201);
    },
  )
  /**
   * List artifacts with optional filters, search, and cursor-based pagination.
   * Requires VIEW_ARTIFACTS permission.
   */
  .get(
    "/artifacts",
    authMiddleware,
    zValidator("query", listArtifactsSchema),
    async (c) => {
      const userId = c.get("userId")!;
      const query = c.req.valid("query");

      // F051: Permission check — channel-level if channelId provided, else server-level
      if (query.channelId) {
        const permCheck = await checkChannelViewArtifacts(
          userId,
          query.channelId,
        );
        if (!permCheck.ok) return serviceError(c, permCheck.error);
      } else {
        const permCheck = await checkViewArtifactsPermission(
          userId,
          query.serverId,
        );
        if (!permCheck.ok) return serviceError(c, permCheck.error);
      }

      const result = await artifactService.listArtifacts(query);
      if (!result.ok) return serviceError(c, result.error);
      return c.json(result);
    },
  )
  /**
   * Get a single artifact by ID. Requires VIEW_ARTIFACTS permission.
   */
  .get("/artifacts/:id", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;
    const result = await artifactService.getArtifact(id);
    if (!result.ok) return serviceError(c, result.error);

    // F051: Check VIEW_ARTIFACTS permission in the artifact's server
    const permCheck = await checkViewArtifactsPermission(
      userId,
      result.value.serverId,
    );
    if (!permCheck.ok) return serviceError(c, permCheck.error);

    return c.json(result);
  })
  /**
   * Update an artifact. Only the artifact's author can update it.
   */
  .put(
    "/artifacts/:id",
    authMiddleware,
    zValidator("json", updateArtifactSchema),
    async (c) => {
      const userId = c.get("userId")!;
      const id = c.req.param("id")!;
      const body = c.req.valid("json");
      const result = await artifactService.updateArtifact(id, userId, body);
      if (!result.ok) return serviceError(c, result.error);
      return c.json(result);
    },
  )
  /**
   * Delete an artifact. Allowed by author, agent owner, server owner,
   * or users with MANAGE_ARTIFACTS permission.
   */
  .delete("/artifacts/:id", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;

    // F051: Get the artifact first to find its server for permission check
    const artifactResult = await artifactService.getArtifact(id);
    if (!artifactResult.ok) return serviceError(c, artifactResult.error);

    // Check if user has MANAGE_ARTIFACTS permission
    const manageCheck = await checkManageArtifactsPermission(
      userId,
      artifactResult.value.serverId,
    );
    const hasManagePermission = manageCheck.ok;

    const result = await artifactService.deleteArtifact(
      id,
      userId,
      hasManagePermission,
    );
    if (!result.ok) return serviceError(c, result.error);
    return c.json({ ok: true });
  })
  /**
   * Render an artifact for sandboxed display. Requires VIEW_ARTIFACTS permission.
   */
  .get("/artifacts/:id/render", authMiddleware, async (c) => {
    const userId = c.get("userId")!;
    const id = c.req.param("id")!;

    // Get artifact first for permission check
    const artifactResult = await artifactService.getArtifact(id);
    if (!artifactResult.ok) return serviceError(c, artifactResult.error);

    // F051: Check VIEW_ARTIFACTS permission
    const permCheck = await checkViewArtifactsPermission(
      userId,
      artifactResult.value.serverId,
    );
    if (!permCheck.ok) return serviceError(c, permCheck.error);

    const result = await artifactService.renderArtifact(id);
    if (!result.ok) return serviceError(c, result.error);

    // Set strict CSP headers for sandboxed rendering
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; img-src https:; frame-ancestors 'self';",
    );
    c.header("X-Frame-Options", "SAMEORIGIN");
    c.header("X-Content-Type-Options", "nosniff");

    if (result.value.type === "html") {
      c.header("Content-Type", "text/html; charset=utf-8");
      return c.body(result.value.content);
    }

    // For non-HTML types, return as JSON with content
    return c.json(result);
  });
