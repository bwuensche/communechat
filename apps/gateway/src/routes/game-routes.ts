// Game Routes - Proxy REST API calls to game services (F029 - Bomberman)

import { Hono } from "hono";

const GAME_SERVICE_URL =
  process.env.GAME_SERVICE_URL || "http://localhost:3005";

export const gameRoutes = new Hono();

/**
 * GET /game/maps
 * List available maps for a server
 * Proxies to bomberman service /maps endpoint
 */
gameRoutes.get("/maps", async (c) => {
  const serverId = c.req.query("serverId");

  try {
    const url = serverId
      ? `${GAME_SERVICE_URL}/maps?serverId=${serverId}`
      : `${GAME_SERVICE_URL}/maps`;

    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      return c.json({ ok: false, error: "Game service unavailable" }, 503);
    }

    const data = await response.json();
    return c.json(data, response.status);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (
      errorMessage.includes("ECONNREFUSED") ||
      errorMessage.includes("fetch failed")
    ) {
      // Game service not running - return empty maps
      return c.json({ ok: true, maps: [] });
    }
    console.error("Error proxying to game service /maps:", error);
    return c.json({ ok: false, error: "Failed to fetch maps" }, 500);
  }
});

/**
 * GET /game/maps/:id
 * Get a specific map's details
 * Proxies to bomberman service /maps/:id endpoint
 */
gameRoutes.get("/maps/:id", async (c) => {
  const mapId = c.req.param("id");

  try {
    const response = await fetch(`${GAME_SERVICE_URL}/maps/${mapId}`, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    const contentType = response.headers.get("content-type");
    if (!contentType || !contentType.includes("application/json")) {
      return c.json({ ok: false, error: "Game service unavailable" }, 503);
    }

    const data = await response.json();
    return c.json(data, response.status);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    if (
      errorMessage.includes("ECONNREFUSED") ||
      errorMessage.includes("fetch failed")
    ) {
      return c.json({ ok: false, error: "Game service unavailable" }, 503);
    }
    console.error("Error proxying to game service /maps/:id:", error);
    return c.json({ ok: false, error: "Failed to fetch map" }, 500);
  }
});
