// Internal search routes for Chat Service
// Called by Gateway (no auth middleware - Gateway already authenticated)

import { Hono } from "hono";
import * as searchService from "../services/search-service";

const searchRoutes = new Hono();

// GET /search - Search messages
searchRoutes.get("/", async (c) => {
  const userId = c.req.query("userId");
  const serverId = c.req.query("serverId");
  const q = c.req.query("q");
  const channelId = c.req.query("channelId");
  const authorId = c.req.query("authorId");
  const before = c.req.query("before");
  const after = c.req.query("after");
  const hasFile = c.req.query("hasFile") === "true";
  const hasLink = c.req.query("hasLink") === "true";
  const limit = c.req.query("limit")
    ? parseInt(c.req.query("limit")!)
    : undefined;
  const offset = c.req.query("offset")
    ? parseInt(c.req.query("offset")!)
    : undefined;

  if (!userId || !serverId || !q) {
    return c.json(
      {
        ok: false,
        error: {
          code: "INVALID_INPUT",
          message: "userId, serverId, and q (query) required",
        },
      },
      400,
    );
  }

  const result = await searchService.searchMessages(userId, serverId, {
    q,
    channelId,
    authorId,
    before,
    after,
    hasFile,
    hasLink,
    limit: limit ?? 50,
    offset: offset ?? 0,
  });

  if (!result.ok) {
    return c.json(result, 400);
  }

  return c.json(result);
});

export { searchRoutes };
