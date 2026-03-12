// F045a: Agent Profile Routes
// RESTful API endpoints for agent CRUD and server agent settings

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { authMiddleware } from "../../platform/auth-middleware";
import {
  createAgent,
  listAgents,
  getAgent,
  updateAgent,
  deleteAgent,
  getAgentServerSettings,
  updateAgentServerSettings,
} from "./profile-service";
import { checkMembership } from "../../platform/permissions";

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

// Auth middleware scoped to specific paths
export const agentProfileRoutes = new Hono()
  .use("/servers/*/agents", authMiddleware)
  .use("/servers/*/agents/*", authMiddleware)
  .use("/servers/*/settings/agents", authMiddleware)
  .use("/agents/*", authMiddleware)

  /**
   * Create a new agent user in a server. Checks server membership, validates the
   * owner is a human member, enforces per-user agent limits, and auto-generates
   * an API token with standard agent scopes.
   * @param {string} params.serverId - The server to create the agent in
   * @param {string} body.username - Agent username (2-32 chars, alphanumeric with _ or -)
   * @param {string} body.ownerId - UUID of the human user who will own the agent
   * @param {string} body.displayName - Optional display name (max 64 chars)
   * @param {string} body.description - Optional description (max 500 chars)
   * @param {string[]} body.capabilities - Optional capability tags (max 20 items)
   * @returns {201} AgentCreateResponse with agent profile and API token
   * @throws {400} AGENTS_DISABLED | USERNAME_TAKEN | CREATE_FAILED | AGENT_LIMIT_REACHED | TOKEN_FAILED
   * @throws {403} NOT_MEMBER - Requester is not a server member
   * @throws {404} NOT_FOUND - Server not found
   * @throws {422} INVALID_OWNER - Owner is not a human user or not a server member
   */
  .post(
    "/servers/:serverId/agents",
    zValidator("json", createAgentSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const body = c.req.valid("json");

      const result = await createAgent(
        serverId,
        requesterId,
        body.ownerId,
        body,
      );

      if (!result.ok) {
        return c.json(result.error, errorStatus(result.error.code));
      }
      return c.json(result.value, 201);
    },
  )

  /**
   * List all agents in a server. Requires server membership.
   * Returns agent profiles with owner information.
   * @param {string} params.serverId - The server to list agents for
   * @returns {200} Array of AgentProfile objects
   * @throws {403} User is not a member of the server
   */
  .get("/servers/:serverId/agents", async (c) => {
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
  })

  /**
   * Get an agent's profile by its user ID. No membership check required.
   * @param {string} params.userId - The agent's user ID
   * @returns {200} AgentProfile object with owner info
   * @throws {404} NOT_FOUND - Agent does not exist or is not an agent-type user
   */
  .get("/agents/:userId", async (c) => {
    const userId = c.req.param("userId");

    const result = await getAgent(userId);

    if (!result.ok) {
      return c.json(result.error, errorStatus(result.error.code));
    }
    return c.json(result.value);
  })

  /**
   * Update an agent's profile. Only the agent's owner can update it.
   * Merges provided fields into the existing agentMeta.
   * @param {string} params.userId - The agent's user ID
   * @param {string} body.displayName - New display name (max 64 chars)
   * @param {string} body.description - New description (max 500 chars)
   * @param {string[]} body.capabilities - New capability tags (max 20 items)
   * @returns {200} Updated AgentProfile object
   * @throws {403} FORBIDDEN - Requester is not the agent's owner
   * @throws {404} NOT_FOUND - Agent not found
   */
  .patch(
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
  )

  /**
   * Delete an agent user. Only the agent's owner can delete it.
   * Deleting cascades to the members table.
   * @param {string} params.userId - The agent's user ID
   * @returns {200} { ok: true }
   * @throws {403} FORBIDDEN - Requester is not the agent's owner
   * @throws {404} NOT_FOUND - Agent not found
   */
  .delete("/agents/:userId", async (c) => {
    const requesterId = c.get("userId");
    const userId = c.req.param("userId");

    const result = await deleteAgent(userId, requesterId);

    if (!result.ok) {
      return c.json(result.error, errorStatus(result.error.code));
    }
    return c.json({ ok: true });
  })

  /**
   * Get agent settings for a server (agentsEnabled, maxAgentsPerUser).
   * Requires server membership.
   * @param {string} params.serverId - The server ID
   * @returns {200} AgentServerSettings object
   * @throws {403} User is not a member of the server
   * @throws {404} NOT_FOUND - Server not found
   */
  .get("/servers/:serverId/settings/agents", async (c) => {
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
  })

  /**
   * Update agent settings for a server. Only the server owner can update.
   * @param {string} params.serverId - The server ID
   * @param {boolean} body.agentsEnabled - Whether agents are enabled
   * @param {number} body.maxAgentsPerUser - Max agents per user (0-50)
   * @returns {200} Updated AgentServerSettings object
   * @throws {403} FORBIDDEN - Requester is not the server owner
   * @throws {404} NOT_FOUND - Server not found
   */
  .patch(
    "/servers/:serverId/settings/agents",
    zValidator("json", updateSettingsSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const body = c.req.valid("json");

      const result = await updateAgentServerSettings(
        serverId,
        requesterId,
        body,
      );

      if (!result.ok) {
        return c.json(result.error, errorStatus(result.error.code));
      }
      return c.json(result.value);
    },
  );
