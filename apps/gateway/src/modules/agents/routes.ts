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
import { authMiddleware } from "../../platform/auth-middleware";
import * as contextService from "./context-service";
import * as memoryService from "./memory-service";
import * as agentStatusService from "./agent-status-service";
import * as threadService from "./thread-service";
import * as searchService from "../search/service";
import { checkRateLimitGeneric, RATE_LIMITS } from "../../platform/redis";
import type { AgentStatusColor } from "@commune/types";

// Apply auth to all agent routes
const agentRoutes = new Hono()
  .use("*", authMiddleware)

  // ============ Agent Context API ============

  /**
   * Get channel context for an agent. Returns recent messages, members, and
   * channel metadata based on the include parameter.
   * @param {string} params.channelId - The channel to get context for
   * @param {number} query.limit - Max messages to return
   * @param {string[]} query.include - Sections to include (e.g. "members", "pins")
   * @param {string} query.since - ISO timestamp to fetch messages after
   * @returns {200} Channel context with requested sections
   * @throws {403} NOT_MEMBER - Agent is not a member of the channel's server
   * @throws {400} Invalid request parameters
   */
  .get(
    "/channels/:channelId/context",
    zValidator("query", agentContextQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const { limit, include, since } = c.req.valid("query");

      const result = await contextService.getChannelContext(channelId, userId, {
        limit,
        include,
        since,
      });

      if (!result.ok) {
        return c.json(result, result.error.code === "NOT_MEMBER" ? 403 : 400);
      }

      return c.json(result);
    },
  )

  // ============ Channel Activity API ============

  /**
   * Get channel activity summary since a given timestamp.
   * Useful for agents to detect new messages without fetching full context.
   * @param {string} params.channelId - The channel to check activity for
   * @param {string} query.since - ISO timestamp to check activity after
   * @returns {200} Activity summary (message count, active users, etc.)
   * @throws {403} NOT_MEMBER - Agent is not a member of the channel's server
   * @throws {400} Invalid request parameters
   */
  .get(
    "/channels/:channelId/activity",
    zValidator("query", agentActivityQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const channelId = c.req.param("channelId");
      const { since } = c.req.valid("query");

      const result = await contextService.getChannelActivity(
        channelId,
        userId,
        since,
      );

      if (!result.ok) {
        return c.json(result, result.error.code === "NOT_MEMBER" ? 403 : 400);
      }

      return c.json(result);
    },
  )

  // ============ Agent Search API ============

  /**
   * Search messages within a server, optimized for agent consumption.
   * Rate limited to 20 requests per minute. Supports filters by channel,
   * author, date range, file/link presence, and thread context.
   * @param {string} params.serverId - The server to search in
   * @param {string} query.q - Search query string
   * @param {string[]} query.channelIds - Filter to specific channel IDs
   * @param {string[]} query.channelNames - Filter to specific channel names
   * @param {string} query.from - Filter by author username
   * @param {number} query.limit - Max results (default varies)
   * @param {number} query.offset - Offset for pagination
   * @param {boolean} query.includeFacets - Include faceted counts in response
   * @returns {200} Search results with messages and optional facets
   * @throws {403} NOT_MEMBER - Agent is not a member of the server
   * @throws {429} RATE_LIMITED - Too many search requests
   * @throws {400} Invalid search parameters
   */
  .get(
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

      const result = await searchService.searchMessagesForAgent(
        userId,
        serverId,
        {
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
        },
      );

      if (!result.ok) {
        const { code, message } = result.error;
        const status =
          code === "NOT_MEMBER"
            ? 403
            : code === "PERMISSION_DENIED"
              ? 403
              : 400;
        return c.json({ code, message }, status);
      }

      return c.json(result.value);
    },
  )

  // ============ Agent Memory API ============

  /**
   * List agent memory keys. Only accessible by agent users.
   * Optionally filter keys by a prefix string.
   * @param {string} query.prefix - Optional key prefix filter
   * @returns {200} List of memory keys
   * @throws {403} NOT_AN_AGENT - Caller is not an agent user
   * @throws {400} Invalid request
   */
  .get(
    "/agents/memory",
    zValidator("query", agentMemoryListQuerySchema),
    async (c) => {
      const userId = c.get("userId");
      const { prefix } = c.req.valid("query");

      // Verify the user is an agent (users.user_type = 'agent')
      const agentResult = await memoryService.verifyAgentUser(userId);
      if (!agentResult.ok) {
        return c.json(agentResult, 403);
      }

      const result = await memoryService.listMemoryKeys(userId, prefix);

      if (!result.ok) {
        return c.json(result, 400);
      }

      return c.json({ ok: true, value: { keys: result.value } });
    },
  )

  /**
   * Get a single agent memory value by key. Only accessible by agent users.
   * @param {string} params.key - The memory key to retrieve
   * @returns {200} The stored value for the key
   * @throws {403} NOT_AN_AGENT - Caller is not an agent user
   * @throws {404} KEY_NOT_FOUND - The key does not exist
   * @throws {400} Invalid request
   */
  .get(
    "/agents/memory/:key",
    zValidator("param", agentMemoryKeyParamSchema),
    async (c) => {
      const userId = c.get("userId");
      const { key } = c.req.valid("param");

      const agentResult = await memoryService.verifyAgentUser(userId);
      if (!agentResult.ok) {
        return c.json(agentResult, 403);
      }

      const result = await memoryService.getMemoryValue(userId, key);

      if (!result.ok) {
        const status =
          result.error.code === "NOT_AN_AGENT"
            ? 403
            : result.error.code === "KEY_NOT_FOUND"
              ? 404
              : 400;
        return c.json(result, status);
      }

      return c.json(result);
    },
  )

  /**
   * Set an agent memory key-value pair. Rate limited to 60 writes per minute.
   * Only accessible by agent users.
   * @param {string} params.key - The memory key to set
   * @param {unknown} body.value - The value to store
   * @returns {200} Confirmation of the stored value
   * @throws {403} NOT_AN_AGENT - Caller is not an agent user
   * @throws {429} RATE_LIMITED - Too many memory write requests
   * @throws {400} Invalid request
   */
  .put(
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

      const agentResult = await memoryService.verifyAgentUser(userId);
      if (!agentResult.ok) {
        return c.json(agentResult, 403);
      }

      const { value } = c.req.valid("json");

      const result = await memoryService.setMemoryValue(userId, key, value);

      if (!result.ok) {
        return c.json(result, 400);
      }

      return c.json(result);
    },
  )

  /**
   * Delete an agent memory key. Only accessible by agent users.
   * @param {string} params.key - The memory key to delete
   * @returns {200} Confirmation of deletion
   * @throws {403} NOT_AN_AGENT - Caller is not an agent user
   * @throws {404} KEY_NOT_FOUND - The key does not exist
   * @throws {400} Invalid request
   */
  .delete(
    "/agents/memory/:key",
    zValidator("param", agentMemoryKeyParamSchema),
    async (c) => {
      const userId = c.get("userId");
      const { key } = c.req.valid("param");

      const agentResult = await memoryService.verifyAgentUser(userId);
      if (!agentResult.ok) {
        return c.json(agentResult, 403);
      }

      const result = await memoryService.deleteMemoryValue(userId, key);

      if (!result.ok) {
        const status =
          result.error.code === "NOT_AN_AGENT"
            ? 403
            : result.error.code === "KEY_NOT_FOUND"
              ? 404
              : 400;
        return c.json(result, status);
      }

      return c.json(result);
    },
  )

  // ============ Agent Status API ============

  /**
   * Set agent status in a specific channel. Rate limited to 30 updates per minute.
   * Updates the agent's presence status text and color within the channel context.
   * @param {string} params.channelId - The channel to set status in
   * @param {string} body.text - Status text (max 200 chars, defaults to "")
   * @param {string} body.color - Status color (defaults to "primary")
   * @returns {200} Updated status
   * @throws {404} CHANNEL_NOT_FOUND - Channel does not exist
   * @throws {429} RATE_LIMITED - Too many status updates
   * @throws {400} Invalid request
   */
  .put(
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
    },
  )

  /**
   * Clear agent status in a specific channel.
   * @param {string} params.channelId - The channel to clear status in
   * @returns {200} Confirmation
   * @throws {404} CHANNEL_NOT_FOUND - Channel does not exist
   * @throws {400} Invalid request
   */
  .delete("/channels/:channelId/status", async (c) => {
    const userId = c.get("userId");
    const channelId = c.req.param("channelId");

    const result = await agentStatusService.clearStatus(channelId, userId);

    if (!result.ok) {
      const status = result.error.code === "CHANNEL_NOT_FOUND" ? 404 : 400;
      return c.json(result, status);
    }

    return c.json(result);
  })

  // ============ Agent Thread API (F043) ============

  /**
   * List threads the agent participates in. Rate limited.
   * Supports filtering by channel, status, and cursor-based pagination.
   * @param {string} query.since - ISO timestamp to filter threads updated after
   * @param {string} query.cursor - Cursor for pagination
   * @param {number} query.limit - Max threads to return
   * @param {string} query.status - Filter by thread status
   * @param {string} query.channelId - Filter to a specific channel
   * @returns {200} Paginated list of threads
   * @throws {429} RATE_LIMITED - Too many requests
   * @throws {400} Invalid request parameters
   */
  .get(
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

      const result = await threadService.getAgentThreads(userId, {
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
  )

  /**
   * Get full context for a specific thread. Rate limited.
   * Returns thread messages and metadata for agent processing.
   * @param {string} params.threadId - The thread (parent message) ID
   * @param {number} query.limit - Max messages to return
   * @param {string} query.since - ISO timestamp to fetch messages after
   * @param {string[]} query.include - Additional sections to include
   * @returns {200} Thread context with messages and metadata
   * @throws {403} NOT_MEMBER - Agent is not a member of the thread's server
   * @throws {404} CHANNEL_NOT_FOUND - Thread does not exist
   * @throws {429} RATE_LIMITED - Too many requests
   * @throws {400} Invalid request parameters
   */
  .get(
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

      const result = await threadService.getAgentThreadContext(
        threadId,
        userId,
        {
          limit: query.limit,
          since: query.since,
          include: query.include,
        },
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
    },
  )

  /**
   * Get thread activity for delta sync. Rate limited.
   * Returns threads with new messages since a given timestamp.
   * @param {string} query.since - ISO timestamp to check activity after
   * @param {string} query.channelId - Filter to a specific channel
   * @param {number} query.limit - Max results to return
   * @returns {200} Threads with activity since the given timestamp
   * @throws {429} RATE_LIMITED - Too many requests
   * @throws {400} Invalid request parameters
   */
  .get(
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

      const result = await threadService.getAgentThreadActivity(userId, {
        since: query.since,
        channelId: query.channelId,
        limit: query.limit,
      });

      if (!result.ok) {
        return c.json(result, 400);
      }

      return c.json(result);
    },
  )

  /**
   * Fetch multiple messages by ID in a single batch request. Rate limited.
   * Useful for agents that need to resolve message references.
   * @param {string[]} body.messageIds - Array of message IDs to fetch
   * @returns {200} Map of message IDs to message objects
   * @throws {429} RATE_LIMITED - Too many requests
   * @throws {400} Invalid request body
   */
  .post(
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

      const result = await threadService.batchGetMessages(messageIds, userId);

      if (!result.ok) {
        return c.json(result, 400);
      }

      return c.json(result);
    },
  );

export { agentRoutes };
