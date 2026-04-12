// F060: Agent Binding Routes
// RESTful API endpoints for agent-to-conversation binding CRUD

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { authMiddleware } from "../../platform/auth-middleware";
import {
  createBinding,
  listBindings,
  updateBinding,
  deleteBinding,
} from "./binding-service";
import { serviceError } from "../../platform/route-helpers";

// ============================================================================
// Validation Schemas
// ============================================================================

const createBindingSchema = z.object({
  agentId: z.string().uuid(),
  targetType: z.enum(["channel", "thread", "dm"]),
  targetId: z.string().uuid(),
  priority: z.number().int().min(0).max(100).optional(),
  enabled: z.boolean().optional(),
  requireMentionOverride: z.boolean().nullable().optional(),
});

const updateBindingSchema = z.object({
  priority: z.number().int().min(0).max(100).optional(),
  enabled: z.boolean().optional(),
  requireMentionOverride: z.boolean().nullable().optional(),
});

const listBindingsQuery = z.object({
  agentId: z.string().uuid().optional(),
  targetType: z.enum(["channel", "thread", "dm"]).optional(),
  targetId: z.string().uuid().optional(),
});

// ============================================================================
// Routes
// ============================================================================

export const agentBindingRoutes = new Hono()
  .use("/servers/*/agent-bindings", authMiddleware)
  .use("/servers/*/agent-bindings/*", authMiddleware)

  /**
   * Create a new agent binding in a server. Requires ASSIGN_AGENTS permission.
   * Validates agent is a server member and target exists.
   * @param {string} params.serverId - The server to create the binding in
   * @param {string} body.agentId - UUID of the agent to bind
   * @param {string} body.targetType - Type of target: "channel" | "thread" | "dm"
   * @param {string} body.targetId - UUID of the target entity
   * @param {number} body.priority - Binding priority 0-100 (default 0)
   * @param {boolean} body.enabled - Whether binding is active (default true)
   * @param {boolean|null} body.requireMentionOverride - Override mention requirement
   * @returns {201} AgentBinding object
   * @throws {400} DUPLICATE_BINDING | CREATE_FAILED | INVALID_INPUT
   * @throws {403} PERMISSION_DENIED | NOT_MEMBER
   * @throws {404} NOT_FOUND - Agent or target not found
   */
  .post(
    "/servers/:serverId/agent-bindings",
    zValidator("json", createBindingSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const body = c.req.valid("json");

      const result = await createBinding(serverId, requesterId, body);

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value, 201);
    },
  )

  /**
   * List agent bindings in a server. Requires server membership.
   * Supports optional filters by agentId, targetType, and targetId.
   * @param {string} params.serverId - The server to list bindings for
   * @param {string} query.agentId - Filter by agent UUID
   * @param {string} query.targetType - Filter by target type
   * @param {string} query.targetId - Filter by target UUID
   * @returns {200} Array of AgentBinding objects
   * @throws {403} NOT_MEMBER - Requester is not a server member
   */
  .get(
    "/servers/:serverId/agent-bindings",
    zValidator("query", listBindingsQuery),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const query = c.req.valid("query");

      const filters: {
        agentId?: string;
        targetType?: string;
        targetId?: string;
      } = {};
      if (query.agentId) filters.agentId = query.agentId;
      if (query.targetType) filters.targetType = query.targetType;
      if (query.targetId) filters.targetId = query.targetId;

      const result = await listBindings(serverId, requesterId, filters);

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value);
    },
  )

  /**
   * Update an agent binding. Requires ASSIGN_AGENTS permission.
   * Allowed fields: priority, enabled, requireMentionOverride.
   * @param {string} params.serverId - The server the binding belongs to
   * @param {string} params.bindingId - The binding ID to update
   * @param {number} body.priority - New priority 0-100
   * @param {boolean} body.enabled - New enabled state
   * @param {boolean|null} body.requireMentionOverride - New mention override
   * @returns {200} Updated AgentBinding object
   * @throws {403} PERMISSION_DENIED - Missing ASSIGN_AGENTS permission
   * @throws {404} NOT_FOUND - Binding not found in this server
   */
  .patch(
    "/servers/:serverId/agent-bindings/:bindingId",
    zValidator("json", updateBindingSchema),
    async (c) => {
      const requesterId = c.get("userId");
      const serverId = c.req.param("serverId");
      const bindingId = c.req.param("bindingId");
      const body = c.req.valid("json");

      const result = await updateBinding(
        bindingId,
        serverId,
        requesterId,
        body,
      );

      if (!result.ok) return serviceError(c, result.error);
      return c.json(result.value);
    },
  )

  /**
   * Delete an agent binding. Requires ASSIGN_AGENTS permission.
   * @param {string} params.serverId - The server the binding belongs to
   * @param {string} params.bindingId - The binding ID to delete
   * @returns {200} { ok: true }
   * @throws {403} PERMISSION_DENIED - Missing ASSIGN_AGENTS permission
   * @throws {404} NOT_FOUND - Binding not found in this server
   */
  .delete("/servers/:serverId/agent-bindings/:bindingId", async (c) => {
    const requesterId = c.get("userId");
    const serverId = c.req.param("serverId");
    const bindingId = c.req.param("bindingId");

    const result = await deleteBinding(bindingId, serverId, requesterId);

    if (!result.ok) return serviceError(c, result.error);
    return c.json({ ok: true });
  });
