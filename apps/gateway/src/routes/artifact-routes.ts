// F045d: Artifact Routes
// RESTful API endpoints for agent-produced artifacts

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware, requireScope } from "../middleware/auth-middleware";
import { checkMembership } from "../lib/permissions";
import * as artifactService from "../services/artifact-service";

export const artifactRoutes = new Hono();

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

// POST /artifacts — create artifact
artifactRoutes.post(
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
);

// GET /artifacts — list artifacts
artifactRoutes.get(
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
);

// GET /artifacts/:id — get single artifact
artifactRoutes.get("/artifacts/:id", authMiddleware, async (c) => {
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
});

// PUT /artifacts/:id — update artifact
artifactRoutes.put(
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
);

// DELETE /artifacts/:id — delete artifact
artifactRoutes.delete("/artifacts/:id", authMiddleware, async (c) => {
  const userId = c.get("userId");
  const id = c.req.param("id");
  const result = await artifactService.deleteArtifact(id, userId);
  if (!result.ok) {
    return c.json(result, errorStatus(result.error.code));
  }
  return c.json({ ok: true });
});

// GET /artifacts/:id/render — sandboxed HTML rendering
artifactRoutes.get("/artifacts/:id/render", authMiddleware, async (c) => {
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
