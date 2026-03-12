// F045d: Artifact Routes
// RESTful API endpoints for agent-produced artifacts

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware, requireScope } from "../../platform/auth-middleware";
import { checkMembership } from "../../platform/permissions";
import * as artifactService from "./artifact-service";

// ============================================================================
// Helper: map error codes to HTTP status
// ============================================================================

function errorStatus(code: string): 400 | 403 | 404 {
  switch (code) {
    case "NOT_FOUND":
      return 404;
    case "FORBIDDEN":
    case "NOT_MEMBER":
      return 403;
    default:
      return 400;
  }
}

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
  limit: z.coerce.number().min(1).max(100).default(20).optional(),
  before: z.string().optional(),
});

// ============================================================================
// Routes
// ============================================================================

export const artifactRoutes = new Hono()
  /**
   * Create a new artifact. Requires agent:artifacts scope and server membership.
   * Validates content size (max 5MB), title (max 255 chars), and type.
   * Broadcasts artifact:created event to the server via WebSocket.
   * @param {string} body.serverId - The server to create the artifact in
   * @param {string} body.channelId - Optional channel association
   * @param {string} body.type - Artifact type: html | markdown | json | image | text
   * @param {string} body.title - Artifact title (1-255 chars)
   * @param {string} body.summary - Optional summary (max 500 chars)
   * @param {string} body.content - Artifact content (min 1 char)
   * @param {object} body.metadata - Optional arbitrary metadata
   * @returns {201} Created Artifact object
   * @throws {400} INVALID_TYPE | CONTENT_TOO_LARGE | TITLE_TOO_LONG | SUMMARY_TOO_LONG | CREATE_FAILED
   * @throws {403} NOT_MEMBER - Author is not a member of the server
   */
  .post(
    "/artifacts",
    authMiddleware,
    requireScope("agent:artifacts"),
    zValidator("json", createArtifactSchema),
    async (c) => {
      const userId = c.get("userId");
      const body = c.req.valid("json");
      const result = await artifactService.createArtifact(userId, body);
      if (!result.ok) {
        return c.json(result, errorStatus(result.error.code));
      }
      return c.json(result, 201);
    },
  )
  /**
   * List artifacts in a server with optional filters and cursor-based pagination.
   * Requires server membership. Filters by author, channel, and type.
   * @param {string} query.serverId - The server to list artifacts for (required)
   * @param {string} query.authorId - Filter by author user ID
   * @param {string} query.channelId - Filter by channel ID
   * @param {string} query.type - Filter by artifact type
   * @param {number} query.limit - Max results (1-100, default 20)
   * @param {string} query.before - ISO timestamp cursor for pagination
   * @returns {200} { artifacts: Artifact[], hasMore: boolean }
   * @throws {403} FORBIDDEN - User is not a member of the server
   */
  .get(
    "/artifacts",
    authMiddleware,
    zValidator("query", listArtifactsSchema),
    async (c) => {
      const userId = c.get("userId");
      const query = c.req.valid("query");

      // Check membership (serverId is required in the query schema)
      const memberCheck = await checkMembership(userId, query.serverId);
      if (!memberCheck.ok) {
        return c.json(
          {
            ok: false,
            error: { code: "FORBIDDEN", message: memberCheck.error.message },
          },
          403,
        );
      }

      const result = await artifactService.listArtifacts(query);
      if (!result.ok) {
        return c.json(result, 400);
      }
      return c.json(result);
    },
  )
  /**
   * Get a single artifact by ID. Requires membership in the artifact's server.
   * @param {string} params.id - The artifact ID
   * @returns {200} Artifact object
   * @throws {403} FORBIDDEN - User is not a member of the artifact's server
   * @throws {404} NOT_FOUND - Artifact does not exist
   */
  .get("/artifacts/:id", authMiddleware, async (c) => {
    const userId = c.get("userId");
    const id = c.req.param("id");
    const result = await artifactService.getArtifact(id);
    if (!result.ok) {
      return c.json(result, 404);
    }

    // Check membership in the artifact's server
    const memberCheck = await checkMembership(userId, result.value.serverId);
    if (!memberCheck.ok) {
      return c.json(
        {
          ok: false,
          error: { code: "FORBIDDEN", message: memberCheck.error.message },
        },
        403,
      );
    }

    return c.json(result);
  })
  /**
   * Update an artifact. Requires agent:artifacts scope. Only the artifact's
   * author can update it. Broadcasts artifact:updated event to the server.
   * @param {string} params.id - The artifact ID
   * @param {string} body.title - New title (1-255 chars)
   * @param {string} body.summary - New summary (max 500 chars)
   * @param {string} body.content - New content
   * @param {object} body.metadata - New metadata
   * @param {boolean} body.pinned - Pin/unpin the artifact
   * @returns {200} Updated Artifact object
   * @throws {403} FORBIDDEN - Requester is not the artifact author
   * @throws {404} NOT_FOUND - Artifact does not exist
   * @throws {400} CONTENT_TOO_LARGE | TITLE_TOO_LONG | SUMMARY_TOO_LONG | UPDATE_FAILED
   */
  .put(
    "/artifacts/:id",
    authMiddleware,
    requireScope("agent:artifacts"),
    zValidator("json", updateArtifactSchema),
    async (c) => {
      const userId = c.get("userId");
      const id = c.req.param("id");
      const body = c.req.valid("json");
      const result = await artifactService.updateArtifact(id, userId, body);
      if (!result.ok) {
        return c.json(result, errorStatus(result.error.code));
      }
      return c.json(result);
    },
  )
  /**
   * Delete an artifact. Allowed by the artifact author, agent owner, or server owner.
   * Broadcasts artifact:deleted event to the server.
   * @param {string} params.id - The artifact ID
   * @returns {200} { ok: true }
   * @throws {403} FORBIDDEN - Requester lacks permission to delete
   * @throws {404} NOT_FOUND - Artifact does not exist
   */
  .delete("/artifacts/:id", authMiddleware, async (c) => {
    const userId = c.get("userId");
    const id = c.req.param("id");
    const result = await artifactService.deleteArtifact(id, userId);
    if (!result.ok) {
      return c.json(result, errorStatus(result.error.code));
    }
    return c.json({ ok: true });
  })
  /**
   * Render an artifact for sandboxed display. For HTML artifacts, sanitizes content
   * and returns raw HTML with strict CSP headers. For non-HTML types, returns
   * content as JSON. Requires membership in the artifact's server.
   * @param {string} params.id - The artifact ID
   * @returns {200} Sanitized HTML (text/html) for HTML artifacts, or JSON for others
   * @throws {403} FORBIDDEN - User is not a member of the artifact's server
   * @throws {404} NOT_FOUND - Artifact does not exist
   */
  .get("/artifacts/:id/render", authMiddleware, async (c) => {
    const userId = c.get("userId");
    const id = c.req.param("id");

    // Get artifact first for membership check (renderArtifact doesn't return serverId)
    const artifactResult = await artifactService.getArtifact(id);
    if (!artifactResult.ok) {
      return c.json(artifactResult, 404);
    }

    // Check membership in the artifact's server
    const memberCheck = await checkMembership(
      userId,
      artifactResult.value.serverId,
    );
    if (!memberCheck.ok) {
      return c.json(
        {
          ok: false,
          error: { code: "FORBIDDEN", message: memberCheck.error.message },
        },
        403,
      );
    }

    const result = await artifactService.renderArtifact(id);
    if (!result.ok) {
      return c.json(result, 404);
    }

    // Set strict CSP headers for sandboxed rendering
    // frame-ancestors 'self' allows embedding in iframes from the same origin
    c.header(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; frame-ancestors 'self';",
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
