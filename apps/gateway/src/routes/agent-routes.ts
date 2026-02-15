// Gateway agent API routes (F038)
// All routes use authMiddleware — agent authenticates via JWT

import { Hono } from "hono";
import { z } from "zod";
import { zValidator } from "@hono/zod-validator";
import {
  agentContextQuerySchema,
  agentActivityQuerySchema,
  agentSearchQuerySchema,
  agentMemoryListQuerySchema,
  agentMemoryKeyParamSchema,
  agentMemorySetBodySchema,
  agentThreadListQuerySchema,
  agentThreadContextQuerySchema,
  agentThreadActivityQuerySchema,
  batchMessagesBodySchema,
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
      inThread: query.inThread,
    });

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_MEMBER" ? 403 : 400);
    }

    return c.json(result);
  },
);

// ============ Agent Memory API ============

// GET /agents/memory - List keys
agentRoutes.get(
  "/agents/memory",
  zValidator("query", agentMemoryListQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const { prefix } = c.req.valid("query");

    const result = await chatClient.getAgentMemoryKeys(userId, prefix);

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_A_BOT" ? 403 : 400);
    }

    return c.json(result);
  },
);

// GET /agents/memory/:key - Get value
agentRoutes.get(
  "/agents/memory/:key",
  zValidator("param", agentMemoryKeyParamSchema),
  async (c) => {
    const userId = c.get("userId");
    const { key } = c.req.valid("param");

    const result = await chatClient.getAgentMemoryValue(userId, key);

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

// PUT /agents/memory/:key - Set value
agentRoutes.put(
  "/agents/memory/:key",
  zValidator("param", agentMemoryKeyParamSchema),
  zValidator("json", agentMemorySetBodySchema),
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

    const result = await chatClient.setAgentMemoryValue(userId, key, value);

    if (!result.ok) {
      return c.json(result, result.error.code === "NOT_A_BOT" ? 403 : 400);
    }

    return c.json(result);
  },
);

// DELETE /agents/memory/:key - Delete value
agentRoutes.delete(
  "/agents/memory/:key",
  zValidator("param", agentMemoryKeyParamSchema),
  async (c) => {
    const userId = c.get("userId");
    const { key } = c.req.valid("param");

    const result = await chatClient.deleteAgentMemoryValue(userId, key);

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

// ============ Agent Status API ============

// PUT /channels/:channelId/status — Set agent status
agentRoutes.put(
  "/channels/:channelId/status",
  zValidator(
    "json",
    z.object({
      text: z.string().max(200).optional(),
      color: z.string().optional(),
    }),
  ),
  async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    // Rate limit: 30 status updates per minute
    const rateLimitResult = await checkRateLimitGeneric(
      userId,
      "agentStatus",
      RATE_LIMITS.agentStatus,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many status update requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
        },
        429,
      );
    }

    const body = c.req.valid("json");
    const text = body.text ?? "";
    const color = body.color ?? "primary";

    const result = await chatClient.setAgentStatus(
      channelId,
      userId,
      text,
      color,
    );

    if (!result.ok) {
      const status = result.error.code === "CHANNEL_NOT_FOUND" ? 404 : 400;
      return c.json(result, status);
    }

    return c.json(result);
  },
);

// DELETE /channels/:channelId/status — Clear agent status
agentRoutes.delete("/channels/:channelId/status", async (c) => {
  const userId = c.get("userId");
  const channelId = c.req.param("channelId");

  const result = await chatClient.clearAgentStatus(channelId, userId);

  if (!result.ok) {
    const status = result.error.code === "CHANNEL_NOT_FOUND" ? 404 : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// ============ Agent Thread API (F043) ============

// GET /agents/threads — List agent's threads
agentRoutes.get(
  "/agents/threads",
  zValidator("query", agentThreadListQuerySchema),
  async (c) => {
    const userId = c.get("userId");

    const rateLimitResult = await checkRateLimitGeneric(
      userId,
      "agentThreadList",
      RATE_LIMITS.agentThreadList,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
        },
        429,
      );
    }

    const query = c.req.valid("query");

    const result = await chatClient.getAgentThreads(userId, {
      since: query.since,
      cursor: query.cursor,
      limit: query.limit,
      status: query.status,
      channelId: query.channelId,
    });

    if (!result.ok) {
      return c.json(result, 400);
    }

    return c.json(result);
  },
);

// GET /agents/threads/:threadId/context — Thread context
agentRoutes.get(
  "/agents/threads/:threadId/context",
  zValidator("query", agentThreadContextQuerySchema),
  async (c) => {
    const userId = c.get("userId");
    const threadId = c.req.param("threadId");

    const rateLimitResult = await checkRateLimitGeneric(
      userId,
      "agentThreadContext",
      RATE_LIMITS.agentThreadContext,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
        },
        429,
      );
    }

    const query = c.req.valid("query");

    const result = await chatClient.getAgentThreadContext(threadId, userId, {
      limit: query.limit,
      since: query.since,
      include: query.include,
    });

    if (!result.ok) {
      const status =
        result.error.code === "NOT_MEMBER"
          ? 403
          : result.error.code === "CHANNEL_NOT_FOUND"
            ? 404
            : 400;
      return c.json(result, status);
    }

    return c.json(result);
  },
);

// GET /agents/threads/activity — Thread activity (delta sync)
agentRoutes.get(
  "/agents/threads/activity",
  zValidator("query", agentThreadActivityQuerySchema),
  async (c) => {
    const userId = c.get("userId");

    const rateLimitResult = await checkRateLimitGeneric(
      userId,
      "agentThreadActivity",
      RATE_LIMITS.agentThreadActivity,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
        },
        429,
      );
    }

    const query = c.req.valid("query");

    const result = await chatClient.getAgentThreadActivity(userId, {
      since: query.since,
      channelId: query.channelId,
      limit: query.limit,
    });

    if (!result.ok) {
      return c.json(result, 400);
    }

    return c.json(result);
  },
);

// POST /agents/messages/batch — Batch message fetch
agentRoutes.post(
  "/agents/messages/batch",
  zValidator("json", batchMessagesBodySchema),
  async (c) => {
    const userId = c.get("userId");

    const rateLimitResult = await checkRateLimitGeneric(
      userId,
      "agentBatchMessages",
      RATE_LIMITS.agentBatchMessages,
    );
    if (!rateLimitResult.allowed) {
      return c.json(
        {
          ok: false,
          error: {
            code: "RATE_LIMITED",
            message: `Too many requests. Try again in ${rateLimitResult.resetIn} seconds.`,
          },
        },
        429,
      );
    }

    const { messageIds } = c.req.valid("json");

    const result = await chatClient.batchGetMessages(userId, messageIds);

    if (!result.ok) {
      return c.json(result, 400);
    }

    return c.json(result);
  },
);

export { agentRoutes };
