// Gateway agent API routes (F038)
// All routes use authMiddleware — agent authenticates via JWT

import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import {
  agentContextQuerySchema,
  agentActivityQuerySchema,
  agentSearchQuerySchema,
  botMemoryListQuerySchema,
  botMemoryKeyParamSchema,
  botMemorySetBodySchema,
} from "@commune/utils";
import { authMiddleware } from "../middleware/auth-middleware";
import * as chatClient from "../lib/chat-client";
import { checkRateLimitGeneric, RATE_LIMITS } from "../lib/redis";

const agentRoutes = new Hono();

// Apply auth to all agent routes
agentRoutes.use("*", authMiddleware);

// ============ Agent Context API ============

// GET /channels/:channelId/context
agentRoutes.get(
  "/channels/:channelId/context",
  zValidator("query", agentContextQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { limit, include, since } = c.req.valid("query");

    const result = await chatClient.getChannelContext(channelId, userId, {
      limit,
      include: include ? include.join(",") : undefined,
      since,
    });

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_MEMBER" ? 403 : 400);
    }

    return c.json(result);
  },
);

// ============ Channel Activity API ============

// GET /channels/:channelId/activity
agentRoutes.get(
  "/channels/:channelId/activity",
  zValidator("query", agentActivityQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");
    const { since } = c.req.valid("query");

    const result = await chatClient.getChannelActivity(
      channelId,
      userId,
      since,
    );

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_MEMBER" ? 403 : 400);
    }

    return c.json(result);
  },
);

// ============ Agent Search API ============

// GET /servers/:serverId/search/agent
agentRoutes.get(
  "/servers/:serverId/search/agent",
  zValidator("query", agentSearchQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const serverId = c.req.param("serverId");

    // Rate limit: 20 agent searches per minute
    const rateLimitResult = await checkRateLimitGeneric(
      userId,
      "agentSearch",
      RATE_LIMITS.agentSearch,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many search requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
        },
        429,
      );
    }

    const query = c.req.valid("query");

    const result = await chatClient.searchMessagesForAgent(userId, serverId, {
      q: query.q,
      channelIds: query.channelIds,
      channelNames: query.channelNames,
      from: query.from,
      before: query.before,
      after: query.after,
      hasFile: query.hasFile ?? false,
      hasLink: query.hasLink ?? false,
      limit: query.limit,
      offset: query.offset,
      includeFacets: query.includeFacets ?? false,
    });

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_MEMBER" ? 403 : 400);
    }

    return c.json(result);
  },
);

// ============ Bot Memory API ============

// GET /bots/memory - List keys
agentRoutes.get(
  "/bots/memory",
  zValidator("query", botMemoryListQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const { prefix } = c.req.valid("query");

    const result = await chatClient.getBotMemoryKeys(userId, prefix);

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_A_BOT" ? 403 : 400);
    }

    return c.json(result);
  },
);

// GET /bots/memory/:key - Get value
agentRoutes.get(
  "/bots/memory/:key",
  zValidator("param", botMemoryKeyParamSchema),
  async (c) => {
    const userId = c.get("userId");
    const { key } = c.req.valid("param");

    const result = await chatClient.getBotMemoryValue(userId, key);

    if (!result.ok) {
      const status =
        result.error.code === "NOT_A_BOT"
          ? 403
          : result.error.code === "KEY_NOT_FOUND"
            ? 404
            : 400;
      return c.json(result, status);
    }

    return c.json(result);
  },
);

// PUT /bots/memory/:key - Set value
agentRoutes.put(
  "/bots/memory/:key",
  zValidator("param", botMemoryKeyParamSchema),
  zValidator("json", botMemorySetBodySchema),
  async (c) => {
    const userId = c.get("userId");
    const { key } = c.req.valid("param");

    // Rate limit: 60 memory writes per minute
    const rateLimitResult = await checkRateLimitGeneric(
      userId,
      "agentMemoryWrite",
      RATE_LIMITS.agentMemoryWrite,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many memory write requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
        },
        429,
      );
    }

    const { value } = c.req.valid("json");

    const result = await chatClient.setBotMemoryValue(userId, key, value);

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_A_BOT" ? 403 : 400);
    }

    return c.json(result);
  },
);

// DELETE /bots/memory/:key - Delete value
agentRoutes.delete(
  "/bots/memory/:key",
  zValidator("param", botMemoryKeyParamSchema),
  async (c) => {
    const userId = c.get("userId");
    const { key } = c.req.valid("param");

    const result = await chatClient.deleteBotMemoryValue(userId, key);

    if (!result.ok) {
      const status =
        result.error.code === "NOT_A_BOT"
          ? 403
          : result.error.code === "KEY_NOT_FOUND"
            ? 404
            : 400;
      return c.json(result, status);
    }

    return c.json(result);
  },
);

export { agentRoutes };
