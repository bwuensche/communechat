// Internal Routes - Called by Gateway to manage games

import { Hono } from "hono";
import { sessionManager } from "../sessions/session-manager";
import { GameLoop } from "../engine/game-loop";
import type { BombermanGameSettings, Direction } from "@commune/types";

export const internalRoutes = new Hono();

// Reference to the game loop (set from index.ts)
let gameLoop: GameLoop | null = null;

export function setGameLoop(loop: GameLoop): void {
  gameLoop = loop;
}

/**
 * POST /internal/create
 * Create a new game
 */
internalRoutes.post("/create", async (c) => {
  const body = await c.req.json<{
    channelId: string;
    serverId: string;
    hostId: string;
    hostUsername: string;
    hostAvatarUrl: string | null;
    mapId?: string;
    settings?: Partial<BombermanGameSettings>;
  }>();

  try {
    const lobby = await sessionManager.createGame(
      body.channelId,
      body.serverId,
      body.hostId,
      body.hostUsername,
      body.hostAvatarUrl,
      body.mapId,
      body.settings,
    );

    return c.json({ ok: true, game: lobby });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to create game";
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/join
 * Join an existing game
 */
internalRoutes.post("/join", async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    username: string;
    avatarUrl: string | null;
  }>();

  try {
    const player = await sessionManager.joinGame(
      body.gameId,
      body.playerId,
      body.username,
      body.avatarUrl,
    );

    return c.json({ ok: true, player });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to join game";
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/leave
 * Leave a game
 */
internalRoutes.post("/leave", async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
  }>();

  try {
    await sessionManager.leaveGame(body.gameId, body.playerId);
    return c.json({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to leave game";
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/ready
 * Set player ready status
 */
internalRoutes.post("/ready", async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    ready: boolean;
  }>();

  try {
    await sessionManager.setPlayerReady(body.gameId, body.playerId, body.ready);
    return c.json({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to set ready status";
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/change-map
 * Change the map for a lobby (host only)
 */
internalRoutes.post("/change-map", async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    mapId: string;
  }>();

  try {
    const result = await sessionManager.changeMap(
      body.gameId,
      body.playerId,
      body.mapId,
    );
    return c.json({ ok: true, ...result });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to change map";
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/start
 * Start a game
 */
internalRoutes.post("/start", async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
  }>();

  try {
    const instance = sessionManager.getGame(body.gameId);
    if (!instance) {
      return c.json({ ok: false, error: "Game not found" }, 404);
    }

    // Only host can start
    if (instance.lobby.hostId !== body.playerId) {
      return c.json({ ok: false, error: "Only host can start the game" }, 403);
    }

    if (!gameLoop) {
      return c.json({ ok: false, error: "Game loop not initialized" }, 500);
    }

    await gameLoop.startGame(body.gameId);
    return c.json({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to start game";
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * POST /internal/input
 * Process player input (move, bomb, etc.)
 */
internalRoutes.post("/input", async (c) => {
  const body = await c.req.json<{
    gameId: string;
    playerId: string;
    type: "move" | "stop_move" | "bomb";
    direction?: Direction;
    sequence: number;
  }>();

  try {
    sessionManager.queueInput(body.gameId, {
      playerId: body.playerId,
      type: body.type,
      direction: body.direction !== "none" ? body.direction : undefined,
      sequence: body.sequence,
      timestamp: Date.now(),
    });

    return c.json({ ok: true });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Failed to process input";
    return c.json({ ok: false, error: message }, 400);
  }
});

/**
 * GET /internal/game/:id
 * Get game state
 */
internalRoutes.get("/game/:id", async (c) => {
  const gameId = c.req.param("id");

  const instance = sessionManager.getGame(gameId);
  if (!instance) {
    return c.json({ ok: false, error: "Game not found" }, 404);
  }

  return c.json({
    ok: true,
    lobby: instance.lobby,
    state: instance.state,
  });
});

/**
 * GET /internal/channel/:channelId/games
 * Get active games in a channel
 */
internalRoutes.get("/channel/:channelId/games", async (c) => {
  const channelId = c.req.param("channelId");

  const games = sessionManager.getGamesInChannel(channelId);
  return c.json({
    ok: true,
    games: games.map((g) => ({
      id: g.lobby.id,
      status: g.lobby.status,
      playerCount: g.lobby.players.length,
      maxPlayers: g.lobby.settings.maxPlayers,
      mapName: g.lobby.mapName,
      hostUsername: g.lobby.players.find((p) => p.id === g.lobby.hostId)
        ?.username,
    })),
  });
});

/**
 * GET /internal/channel/:channelId/lobbies
 * Get open lobbies in a channel (for join dialog)
 * Returns PluginLobbyInfo[] format
 */
internalRoutes.get("/channel/:channelId/lobbies", async (c) => {
  const channelId = c.req.param("channelId");

  const lobbies = sessionManager.getOpenLobbiesForChannel(channelId);
  return c.json({
    ok: true,
    lobbies,
  });
});

/**
 * GET /internal/player/:playerId/game
 * Get the game a player is currently in
 */
internalRoutes.get("/player/:playerId/game", async (c) => {
  const playerId = c.req.param("playerId");

  const instance = sessionManager.getGameByPlayer(playerId);
  if (!instance) {
    return c.json({ ok: true, game: null });
  }

  return c.json({
    ok: true,
    game: {
      id: instance.lobby.id,
      status: instance.lobby.status,
      channelId: instance.lobby.channelId,
    },
  });
});
