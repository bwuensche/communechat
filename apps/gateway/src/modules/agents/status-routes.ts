// Agent status and activity routes (F045c)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware, requireScope } from "../../platform/auth-middleware";
import { checkMembership } from "../../platform/permissions";
import { serviceError } from "../../platform/route-helpers";
import * as presenceService from "../presence/service";
import * as activityService from "./activity-service";
import { broadcastToServer } from "../../ws/connection-manager";
import { db, members, agents, eq, and } from "@commune/db";

const agentStatusRoutes = new Hono()
  /**
   * Update an agent's global status. Requires agent:status scope.
   * Only the agent itself can update its own status (requester must match userId).
   * Updates presence in Redis and broadcasts agent:status events to all
   * servers the agent belongs to. Optionally sets subagent info.
   * @param {string} params.userId - The agent's user ID
   * @param {string} body.activity - Activity description (max 200 chars)
   * @param {string} body.activityDetail - Extended activity detail (max 500 chars)
   * @param {string} body.channelId - Channel the agent is working in
   * @param {object[]} body.subagents - Array of subagent info objects (max 10)
   * @returns {200} { ok: true }
   * @throws {403} FORBIDDEN - Requester is not the agent itself
   */
  .put(
    "/agents/:userId/status",
    authMiddleware,
    requireScope("agent:status"),
    zValidator(
      "json",
      z.object({
        activity: z.string().max(200).optional(),
        activityDetail: z.string().max(500).optional(),
        channelId: z.string().uuid().optional(),
        subagents: z
          .array(
            z.object({
              id: z.string(),
              name: z.string(),
              status: z.string(),
              activity: z.string().optional(),
            }),
          )
          .max(10)
          .optional(),
      }),
    ),
    async (c) => {
      const requesterId = c.get("userId");
      const userId = c.req.param("userId");

      // Only the agent itself can update its own status
      if (requesterId !== userId) {
        return c.json(
          { code: "FORBIDDEN", message: "Can only update own status" },
          403,
        );
      }

      const body = c.req.valid("json");

      await presenceService.updateAgentStatus(
        userId,
        body.activity,
        body.activityDetail,
        body.channelId,
      );

      if (body.subagents) {
        await presenceService.setSubagents(userId, body.subagents);
      }

      // Broadcast status update to all servers the agent belongs to
      // TODO: make this configurable especially with the sub agents for security reasons
      const serverIds = await presenceService.getUserServerIds(userId);
      for (const serverId of serverIds) {
        broadcastToServer(serverId, {
          type: "agent:status",
          userId,
          serverId,
          status: body.activity ? "busy" : "online",
          activity: body.activity,
          activityDetail: body.activityDetail,
          channelId: body.channelId,
          subagents: body.subagents,
        });
      }

      return c.json({ ok: true });
    },
  )
  /**
   * Get the global agent activity feed for a server. Requires server membership.
   * Returns activity events sorted by most recent, with cursor-based pagination.
   * @param {string} query.serverId - The server to get activity for (required)
   * @param {number} query.limit - Max events to return (1-100, default 50)
   * @param {string} query.before - ISO timestamp cursor for pagination
   * @returns {200} { events: ActivityEvent[], hasMore: boolean }
   * @throws {403} User is not a member of the server
   */
  .get(
    "/agents/activity",
    authMiddleware,
    zValidator(
      "query",
      z.object({
        serverId: z.string().uuid(),
        limit: z.coerce.number().min(1).max(100).default(50).optional(),
        before: z.string().optional(),
      }),
    ),
    async (c) => {
      const userId = c.get("userId");
      const query = c.req.valid("query");

      const memberCheck = await checkMembership(userId, query.serverId);
      if (!memberCheck.ok) return serviceError(c, memberCheck.error);

      const result = await activityService.getActivityFeed({
        serverId: query.serverId,
        limit: query.limit,
        before: query.before,
      });
      return c.json(result);
    },
  )
  /**
   * Get the activity feed for a specific agent. Requires the requester to be
   * the agent's owner or share at least one server with the agent.
   * Returns activity events sorted by most recent, with cursor-based pagination.
   * @param {string} params.userId - The agent's user ID
   * @param {number} query.limit - Max events to return (1-100, default 50)
   * @param {string} query.before - ISO timestamp cursor for pagination
   * @returns {200} { events: ActivityEvent[], hasMore: boolean }
   * @throws {403} FORBIDDEN - Requester does not share a server with the agent
   * @throws {404} NOT_FOUND - Agent not found
   */
  .get(
    "/agents/:userId/activity",
    authMiddleware,
    zValidator(
      "query",
      z.object({
        limit: z.coerce.number().min(1).max(100).default(50).optional(),
        before: z.string().optional(),
      }),
    ),
    async (c) => {
      const requesterId = c.get("userId");
      const userId = c.req.param("userId");
      const query = c.req.valid("query");

      // Check authorization: requester must be the agent's owner or share a server
      if (requesterId !== userId) {
        // Look up agent to check ownership
        const agent = await db.query.agents.findFirst({
          where: eq(agents.actorId, userId),
        });

        if (!agent) {
          return c.json({ code: "NOT_FOUND", message: "Agent not found" }, 404);
        }

        if (agent.ownerId !== requesterId) {
          // Check if requester shares at least one server with the agent
          const requesterMembers = db
            .select({ serverId: members.serverId })
            .from(members)
            .where(eq(members.userId, requesterId))
            .as("requester_servers");

          const sharedServer = await db
            .select({ serverId: members.serverId })
            .from(members)
            .innerJoin(
              requesterMembers,
              eq(members.serverId, requesterMembers.serverId),
            )
            .where(eq(members.userId, userId))
            .limit(1);

          if (sharedServer.length === 0) {
            return c.json(
              {
                code: "FORBIDDEN",
                message: "You do not share a server with this agent",
              },
              403,
            );
          }
        }
      }

      const result = await activityService.getActivityFeed({
        userId,
        limit: query.limit,
        before: query.before,
      });
      return c.json(result);
    },
  );

export { agentStatusRoutes };
