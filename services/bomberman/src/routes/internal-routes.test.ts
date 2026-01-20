// Internal routes tests for Game Service
// Tests gateway API endpoints

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";
import {
  createTestLobby,
  createTestLobbyPlayer,
  createTestGameState,
} from "../test-utils";

// Mock dependencies
vi.mock("../sessions/session-manager", () => ({
  sessionManager: {
    createGame: vi.fn(),
    joinGame: vi.fn(),
    leaveGame: vi.fn(),
    setPlayerReady: vi.fn(),
    getGame: vi.fn(),
    getGamesInChannel: vi.fn(),
    getGameByPlayer: vi.fn(),
    canStartGame: vi.fn(),
    queueInput: vi.fn(),
  },
}));

vi.mock("../engine/game-loop", () => ({
  GameLoop: vi.fn().mockImplementation(() => ({
    startGame: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  })),
}));

import { sessionManager } from "../sessions/session-manager";
import { GameLoop } from "../engine/game-loop";

// Recreate the routes for testing (simplified version)
const createTestApp = () => {
  const app = new Hono();
  const gameLoopInstance = new GameLoop();

  app.post("/internal/create", async (c) => {
    const body = await c.req.json();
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

  app.post("/internal/join", async (c) => {
    const body = await c.req.json();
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

  app.post("/internal/leave", async (c) => {
    const body = await c.req.json();
    try {
      await sessionManager.leaveGame(body.gameId, body.playerId);
      return c.json({ ok: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to leave game";
      return c.json({ ok: false, error: message }, 400);
    }
  });

  app.post("/internal/ready", async (c) => {
    const body = await c.req.json();
    try {
      await sessionManager.setPlayerReady(
        body.gameId,
        body.playerId,
        body.ready,
      );
      return c.json({ ok: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to set ready status";
      return c.json({ ok: false, error: message }, 400);
    }
  });

  app.post("/internal/start", async (c) => {
    const body = await c.req.json();
    try {
      const instance = sessionManager.getGame(body.gameId);
      if (!instance) {
        return c.json({ ok: false, error: "Game not found" }, 404);
      }
      if (instance.lobby.hostId !== body.playerId) {
        return c.json(
          { ok: false, error: "Only host can start the game" },
          403,
        );
      }
      await gameLoopInstance.startGame(body.gameId);
      return c.json({ ok: true });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to start game";
      return c.json({ ok: false, error: message }, 400);
    }
  });

  app.post("/internal/input", async (c) => {
    const body = await c.req.json();
    try {
      sessionManager.queueInput(body.gameId, {
        playerId: body.playerId,
        type: body.type,
        direction: body.direction,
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

  app.get("/internal/game/:id", async (c) => {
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

  app.get("/internal/channel/:channelId/games", async (c) => {
    const channelId = c.req.param("channelId");
    const games = sessionManager.getGamesInChannel(channelId);
    return c.json({
      ok: true,
      games: games.map((g: any) => ({
        id: g.lobby.id,
        status: g.lobby.status,
        playerCount: g.lobby.players.length,
        maxPlayers: g.lobby.settings.maxPlayers,
        mapName: g.lobby.mapName,
        hostUsername: g.lobby.players.find((p: any) => p.id === g.lobby.hostId)
          ?.username,
      })),
    });
  });

  app.get("/internal/player/:playerId/game", async (c) => {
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

  return app;
};

describe("Internal Routes", () => {
  let app: Hono;

  beforeEach(() => {
    vi.clearAllMocks();
    app = createTestApp();
  });

  describe("POST /internal/create", () => {
    it("should return 200 with valid request", async () => {
      const mockLobby = createTestLobby();
      (sessionManager.createGame as any).mockResolvedValue(mockLobby);

      const res = await app.request("/internal/create", {
        method: "POST",
        body: JSON.stringify({
          channelId: "channel-1",
          serverId: "server-1",
          hostId: "host-1",
          hostUsername: "HostPlayer",
          hostAvatarUrl: null,
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.game).toBeDefined();
    });

    it("should return error if player in game", async () => {
      (sessionManager.createGame as any).mockRejectedValue(
        new Error("Player is already in a game"),
      );

      const res = await app.request("/internal/create", {
        method: "POST",
        body: JSON.stringify({
          channelId: "channel-1",
          serverId: "server-1",
          hostId: "host-1",
          hostUsername: "HostPlayer",
          hostAvatarUrl: null,
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(400);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(false);
      expect(json.error).toContain("already in a game");
    });
  });

  describe("POST /internal/join", () => {
    it("should return 200 for valid join", async () => {
      const mockPlayer = createTestLobbyPlayer({ id: "player-2" });
      (sessionManager.joinGame as any).mockResolvedValue(mockPlayer);

      const res = await app.request("/internal/join", {
        method: "POST",
        body: JSON.stringify({
          gameId: "game-1",
          playerId: "player-2",
          username: "JoiningPlayer",
          avatarUrl: null,
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.player).toBeDefined();
    });

    it("should return error if game full", async () => {
      (sessionManager.joinGame as any).mockRejectedValue(
        new Error("Game is full"),
      );

      const res = await app.request("/internal/join", {
        method: "POST",
        body: JSON.stringify({
          gameId: "game-1",
          playerId: "player-2",
          username: "JoiningPlayer",
          avatarUrl: null,
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(400);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(false);
      expect(json.error).toContain("full");
    });

    it("should return error if game not found", async () => {
      (sessionManager.joinGame as any).mockRejectedValue(
        new Error("Game not found"),
      );

      const res = await app.request("/internal/join", {
        method: "POST",
        body: JSON.stringify({
          gameId: "non-existent",
          playerId: "player-2",
          username: "JoiningPlayer",
          avatarUrl: null,
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(400);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(false);
    });
  });

  describe("POST /internal/start", () => {
    it("should return 200 if host and conditions met", async () => {
      const mockInstance = {
        lobby: createTestLobby({ hostId: "host-1" }),
        state: null,
        inputQueue: [],
      };
      (sessionManager.getGame as any).mockReturnValue(mockInstance);

      const res = await app.request("/internal/start", {
        method: "POST",
        body: JSON.stringify({
          gameId: "game-1",
          playerId: "host-1",
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
    });

    it("should return error if not host", async () => {
      const mockInstance = {
        lobby: createTestLobby({ hostId: "host-1" }),
        state: null,
        inputQueue: [],
      };
      (sessionManager.getGame as any).mockReturnValue(mockInstance);

      const res = await app.request("/internal/start", {
        method: "POST",
        body: JSON.stringify({
          gameId: "game-1",
          playerId: "not-host",
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(403);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(false);
      expect(json.error).toContain("Only host");
    });

    it("should return error if game not found", async () => {
      (sessionManager.getGame as any).mockReturnValue(undefined);

      const res = await app.request("/internal/start", {
        method: "POST",
        body: JSON.stringify({
          gameId: "non-existent",
          playerId: "host-1",
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(404);
    });
  });

  describe("POST /internal/input", () => {
    it("should queue valid input", async () => {
      const res = await app.request("/internal/input", {
        method: "POST",
        body: JSON.stringify({
          gameId: "game-1",
          playerId: "player-1",
          type: "move",
          direction: "up",
          sequence: 1,
        }),
        headers: { "Content-Type": "application/json" },
      });

      expect(res.status).toBe(200);
      expect(sessionManager.queueInput).toHaveBeenCalledWith(
        "game-1",
        expect.objectContaining({
          playerId: "player-1",
          type: "move",
          direction: "up",
          sequence: 1,
        }),
      );
    });
  });

  describe("GET /internal/game/:id", () => {
    it("should return game state", async () => {
      const mockInstance = {
        lobby: createTestLobby(),
        state: createTestGameState(),
        inputQueue: [],
      };
      (sessionManager.getGame as any).mockReturnValue(mockInstance);

      const res = await app.request("/internal/game/game-1");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.lobby).toBeDefined();
      expect(json.state).toBeDefined();
    });

    it("should return 404 for non-existent game", async () => {
      (sessionManager.getGame as any).mockReturnValue(undefined);

      const res = await app.request("/internal/game/non-existent");

      expect(res.status).toBe(404);
    });
  });

  describe("GET /internal/channel/:channelId/games", () => {
    it("should return games in channel", async () => {
      const mockGames = [
        {
          lobby: createTestLobby({ id: "game-1", channelId: "channel-1" }),
          state: null,
          inputQueue: [],
        },
      ];
      (sessionManager.getGamesInChannel as any).mockReturnValue(mockGames);

      const res = await app.request("/internal/channel/channel-1/games");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.games).toHaveLength(1);
    });
  });

  describe("GET /internal/player/:playerId/game", () => {
    it("should return game for player", async () => {
      const mockInstance = {
        lobby: createTestLobby({ id: "game-1", channelId: "channel-1" }),
        state: null,
        inputQueue: [],
      };
      (sessionManager.getGameByPlayer as any).mockReturnValue(mockInstance);

      const res = await app.request("/internal/player/player-1/game");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.game).toBeDefined();
      expect(json.game.id).toBe("game-1");
    });

    it("should return null if player not in game", async () => {
      (sessionManager.getGameByPlayer as any).mockReturnValue(undefined);

      const res = await app.request("/internal/player/player-1/game");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.game).toBeNull();
    });
  });
});
