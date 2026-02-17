// Internal agent API routes for Chat Service (F038)
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as agentContextService from "../services/agent-context-service";
import * as searchService from "../services/search-service";
import * as agentMemoryService from "../services/agent-memory-service";
import * as agentStatusService from "../services/agent-status-service";
import type { AgentContextInclude, AgentStatusColor } from "@commune/types";

const agentRoutes = new Hono();

// ============ Agent Context API ============

// GET /agent/channels/:channelId/context
agentRoutes.get("/channels/:channelId/context", async (c) => {
  const userId = c.req.query("userId");
  const channelId = c.req.param("channelId");
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const since = c.req.query("since") || undefined;
  const includeParam = c.req.query("include");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const include: AgentContextInclude[] = includeParam
    ? (includeParam.split(",") as AgentContextInclude[])
    : [];

  const result = await agentContextService.getChannelContext(
    channelId,
    userId,
    { limit, include, since },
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

// ============ Channel Activity API ============

// GET /agent/channels/:channelId/activity
agentRoutes.get("/channels/:channelId/activity", async (c) => {
  const userId = c.req.query("userId");
  const channelId = c.req.param("channelId");
  const since = c.req.query("since");

  if (!userId || !since) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "userId and since required",
        },
      },
      400,
    );
  }

  const result = await agentContextService.getChannelActivity(
    channelId,
    userId,
    since,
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

// ============ Agent Search API ============

// GET /agent/search
agentRoutes.get("/search", async (c) => {
  const userId = c.req.query("userId");
  const serverId = c.req.query("serverId");
  const q = c.req.query("q");

  if (!userId || !serverId || !q) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "userId, serverId, and q required",
        },
      },
      400,
    );
  }

  const channelIdsParam = c.req.query("channelIds");
  const channelNamesParam = c.req.query("channelNames");
  const from = c.req.query("from") || undefined;
  const before = c.req.query("before") || undefined;
  const after = c.req.query("after") || undefined;
  const hasFile = c.req.query("hasFile") === "true";
  const hasLink = c.req.query("hasLink") === "true";
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const offset = c.req.query("offset")
    ? parseInt(c.req.query("offset")!)
    : undefined;
  const includeFacets = c.req.query("includeFacets") === "true";
  const inThread = c.req.query("inThread") || undefined;

  const result = await searchService.searchMessagesForAgent(userId, serverId, {
    q,
    channelIds: channelIdsParam ? channelIdsParam.split(",") : undefined,
    channelNames: channelNamesParam ? channelNamesParam.split(",") : undefined,
    from,
    before,
    after,
    hasFile,
    hasLink,
    limit,
    offset,
    includeFacets,
    inThread,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// ============ Agent Memory API ============

// GET /agent/memory/keys - List memory keys
agentRoutes.get("/memory/keys", async (c) => {
  const userId = c.req.query("userId");
  const prefix = c.req.query("prefix") || undefined;

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  // Verify the user is an agent (users.user_type IN ('bot','agent'))
  const agentResult = await agentMemoryService.verifyAgentUser(userId);
  if (!agentResult.ok) {
    return c.json(agentResult, 403);
  }

  const result = await agentMemoryService.listMemoryKeys(userId, prefix);

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json({ ok: true, value: { keys: result.value } });
});

// GET /agent/memory/entries/:key - Get memory value
agentRoutes.get("/memory/entries/:key", async (c) => {
  const userId = c.req.query("userId");
  const key = decodeURIComponent(c.req.param("key"));

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const agentResult = await agentMemoryService.verifyAgentUser(userId);
  if (!agentResult.ok) {
    return c.json(agentResult, 403);
  }

  const result = await agentMemoryService.getMemoryValue(userId, key);

  if (!result.ok) {
    const status = result.error.code === "KEY_NOT_FOUND" ? 404 : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// PUT /agent/memory/entries/:key - Set memory value
agentRoutes.put("/memory/entries/:key", async (c) => {
  const userId = c.req.query("userId");
  const key = decodeURIComponent(c.req.param("key"));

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
  if (body.value === undefined) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "value is required" },
      },
      400,
    );
  }

  const agentResult = await agentMemoryService.verifyAgentUser(userId);
  if (!agentResult.ok) {
    return c.json(agentResult, 403);
  }

  const result = await agentMemoryService.setMemoryValue(
    userId,
    key,
    body.value,
  );

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

// DELETE /agent/memory/entries/:key - Delete memory value
agentRoutes.delete("/memory/entries/:key", async (c) => {
  const userId = c.req.query("userId");
  const key = decodeURIComponent(c.req.param("key"));

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const agentResult = await agentMemoryService.verifyAgentUser(userId);
  if (!agentResult.ok) {
    return c.json(agentResult, 403);
  }

  const result = await agentMemoryService.deleteMemoryValue(userId, key);

  if (!result.ok) {
    const status = result.error.code === "KEY_NOT_FOUND" ? 404 : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

// ============ Agent Status API ============

// PUT /agent/channels/:channelId/status
agentRoutes.put("/channels/:channelId/status", async (c) => {
  const userId = c.req.query("userId");
  const channelId = c.req.param("channelId");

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
  const text = body.text ?? "";
  const color = (body.color ?? "primary") as AgentStatusColor;

  const result = await agentStatusService.setStatus(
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
});

// DELETE /agent/channels/:channelId/status
agentRoutes.delete("/channels/:channelId/status", async (c) => {
  const userId = c.req.query("userId");
  const channelId = c.req.param("channelId");

  if (!userId) {
    return c.json(
      {
        ok: false,
        error: { code: "INVALID_INPUT", message: "userId required" },
      },
      400,
    );
  }

  const result = await agentStatusService.clearStatus(channelId, userId);

  if (!result.ok) {
    const status = result.error.code === "CHANNEL_NOT_FOUND" ? 404 : 400;
    return c.json(result, status);
  }

  return c.json(result);
});

export { agentRoutes };
