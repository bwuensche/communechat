// F045a: Agent Profile Routes
// RESTful API endpoints for agent CRUD and server agent settings

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth-middleware";
import {
  createAgent,
  listAgents,
  getAgent,
  updateAgent,
  deleteAgent,
  getAgentServerSettings,
  updateAgentServerSettings,
} from "../services/agent-profile-service";
import { checkMembership } from "../lib/permissions";

export const agentProfileRoutes = new Hono();

// Auth middleware scoped to specific paths
agentProfileRoutes.use("/servers/*/agents", authMiddleware);
agentProfileRoutes.use("/servers/*/agents/*", authMiddleware);
agentProfileRoutes.use("/servers/*/settings/agents", authMiddleware);
agentProfileRoutes.use("/agents/*", authMiddleware);

// ============================================================================
// Validation Schemas
// ============================================================================

const createAgentSchema = z.object({
  username: z
    .string()
    .min(2)
    .max(32)
    .regex(/^[a-zA-Z0-9_-]+$/, "Username must be alphanumeric with _ or -"),
  displayName: z.string().max(64).optional(),
  description: z.string().max(500).optional(),
  capabilities: z.array(z.string().max(100)).max(20).optional(),
  ownerId: z.string().uuid(),
});

const updateAgentSchema = z.object({
  displayName: z.string().max(64).optional(),
  description: z.string().max(500).optional(),
  capabilities: z.array(z.string().max(100)).max(20).optional(),
});

const updateSettingsSchema = z.object({
  agentsEnabled: z.boolean().optional(),
  maxAgentsPerUser: z.number().int().min(0).max(50).optional(),
});

// ============================================================================
// Helper: map error codes to HTTP status
// ============================================================================

function errorStatus(code: string): 400 | 403 | 404 | 422 {
  switch (code) {
    case "NOT_FOUND":
      return 404;
    case "FORBIDDEN":
    case "NOT_MEMBER":
      return 403;
    case "INVALID_OWNER":
      return 422;
    case "TOKEN_FAILED":
      return 400;
    default:
      return 400;
  }
}

// ============================================================================
// Routes
// ============================================================================

// POST /api/v1/servers/:serverId/agents — create agent
agentProfileRoutes.post(
  "/servers/:serverId/agents",
  zValidator("json", createAgentSchema),
  async (c) => {
    const requesterId = c.get("userId");
    const serverId = c.req.param("serverId");
    const body = c.req.valid("json");

    const result = await createAgent(serverId, requesterId, body.ownerId, body);

    if (!result.ok) {
      return c.json(result.error, errorStatus(result.error.code));
    }
    return c.json(result.value, 201);
  },
);

// GET /api/v1/servers/:serverId/agents — list agents in server
agentProfileRoutes.get("/servers/:serverId/agents", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");

  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return c.json({ error: memberCheck.error.message }, 403);
  }

  const result = await listAgents(serverId);

  if (!result.ok) {
    return c.json(result.error, errorStatus(result.error.code));
  }
  return c.json(result.value);
});

// GET /api/v1/agents/:userId — get agent profile
agentProfileRoutes.get("/agents/:userId", async (c) => {
  const userId = c.req.param("userId");

  const result = await getAgent(userId);

  if (!result.ok) {
    return c.json(result.error, errorStatus(result.error.code));
  }
  return c.json(result.value);
});

// PATCH /api/v1/agents/:userId — update agent
agentProfileRoutes.patch(
  "/agents/:userId",
  zValidator("json", updateAgentSchema),
  async (c) => {
    const requesterId = c.get("userId");
    const userId = c.req.param("userId");
    const body = c.req.valid("json");

    const result = await updateAgent(userId, requesterId, body);

    if (!result.ok) {
      return c.json(result.error, errorStatus(result.error.code));
    }
    return c.json(result.value);
  },
);

// DELETE /api/v1/agents/:userId — delete agent
agentProfileRoutes.delete("/agents/:userId", async (c) => {
  const requesterId = c.get("userId");
  const userId = c.req.param("userId");

  const result = await deleteAgent(userId, requesterId);

  if (!result.ok) {
    return c.json(result.error, errorStatus(result.error.code));
  }
  return c.json({ ok: true });
});

// GET /api/v1/servers/:serverId/settings/agents — get agent settings
agentProfileRoutes.get("/servers/:serverId/settings/agents", async (c) => {
  const userId = c.get("userId");
  const serverId = c.req.param("serverId");

  const memberCheck = await checkMembership(userId, serverId);
  if (!memberCheck.ok) {
    return c.json({ error: memberCheck.error.message }, 403);
  }

  const result = await getAgentServerSettings(serverId);

  if (!result.ok) {
    return c.json(result.error, errorStatus(result.error.code));
  }
  return c.json(result.value);
});

// PATCH /api/v1/servers/:serverId/settings/agents — update agent settings
agentProfileRoutes.patch(
  "/servers/:serverId/settings/agents",
  zValidator("json", updateSettingsSchema),
  async (c) => {
    const requesterId = c.get("userId");
    const serverId = c.req.param("serverId");
    const body = c.req.valid("json");

    const result = await updateAgentServerSettings(serverId, requesterId, body);

    if (!result.ok) {
      return c.json(result.error, errorStatus(result.error.code));
    }
    return c.json(result.value);
  },
);
