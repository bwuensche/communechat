// Agent status and activity routes (F045c)

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import { authMiddleware, requireScope } from "../middleware/auth-middleware";
import { checkMembership } from "../lib/permissions";
import * as presenceService from "../services/presence-service";
import * as activityService from "../services/activity-service";
import { broadcastToServer } from "../ws/connection-manager";

const agentStatusRoutes = new Hono();

// PUT /agents/:userId/status - Update global agent status
agentStatusRoutes.put(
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
);

// GET /agents/activity - Global activity feed for a server
agentStatusRoutes.get(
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
    if (!memberCheck.ok) {
      return c.json({ error: memberCheck.error.message }, 403);
    }

    const result = await activityService.getActivityFeed({
      serverId: query.serverId,
      limit: query.limit,
      before: query.before,
    });
    return c.json(result);
  },
);

// GET /agents/:userId/activity - Per-agent activity feed
agentStatusRoutes.get(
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
    const userId = c.req.param("userId");
    const query = c.req.valid("query");
    const result = await activityService.getActivityFeed({
      userId,
      limit: query.limit,
      before: query.before,
    });
    return c.json(result);
  },
);

export { agentStatusRoutes };
