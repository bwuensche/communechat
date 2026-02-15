// Internal agent thread routes for Chat Service (F043)
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as agentThreadService from "../services/agent-thread-service";
import type { AgentThreadContextInclude } from "@commune/types";

const agentThreadRoutes = new Hono();

// GET /agent-threads/threads — List agent's threads
agentThreadRoutes.get("/threads", async (c) => {
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const since = c.req.query("since") || undefined;
  const cursor = c.req.query("cursor") || undefined;
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const status =
    (c.req.query("status") as "active" | "archived" | "all") || undefined;
  const channelId = c.req.query("channelId") || undefined;

  const result = await agentThreadService.getAgentThreads(userId, {
    since,
    cursor,
    limit,
    status,
    channelId,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// GET /agent-threads/threads/:threadId/context — Thread context
agentThreadRoutes.get("/threads/:threadId/context", async (c) => {
  const userId = c.req.query("userId");
  const threadId = c.req.param("threadId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const since = c.req.query("since") || undefined;
  const includeParam = c.req.query("include");
  const include: AgentThreadContextInclude[] = includeParam
    ? (includeParam.split(",") as AgentThreadContextInclude[])
    : [];

  const result = await agentThreadService.getAgentThreadContext(
    threadId,
    userId,
    { limit, since, include },
  );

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
});

// GET /agent-threads/threads/activity — Thread activity (delta sync)
agentThreadRoutes.get("/threads/activity", async (c) => {
  const userId = c.req.query("userId");
  const since = c.req.query("since");

  if (!userId || !since) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId and since required" },
      },
      400,
    );
  }

  const channelId = c.req.query("channelId") || undefined;
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;

  const result = await agentThreadService.getAgentThreadActivity(userId, {
    since,
    channelId,
    limit,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// POST /agent-threads/messages/batch — Batch message fetch
agentThreadRoutes.post("/messages/batch", async (c) => {
  const userId = c.req.query("userId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const body = await c.req.json();
  const messageIds = body.messageIds;

  if (!Array.isArray(messageIds) || messageIds.length === 0) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "messageIds array required" },
      },
      400,
    );
  }

  if (messageIds.length > 50) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "Maximum 50 messages per batch",
        },
      },
      400,
    );
  }

  const result = await agentThreadService.batchGetMessages(messageIds, userId);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

export { agentThreadRoutes };
