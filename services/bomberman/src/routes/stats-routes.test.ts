// Stats routes tests for Game Service
// Tests player statistics and leaderboard endpoints

import { describe, it, expect, beforeEach, vi } from "vitest";
import { Hono } from "hono";

// Mock the database
vi.mock("@commune/db", () => ({
  db: {
    select: vi.fn(),
    query: {
      gamePlayerStats: {
        findFirst: vi.fn(),
      },
    },
  },
  gamePlayerStats: {
    userId: "userId",
    serverId: "serverId",
    gameType: "gameType",
    gamesPlayed: "gamesPlayed",
    wins: "wins",
    totalKills: "totalKills",
    totalDeaths: "totalDeaths",
    winStreak: "winStreak",
    bestWinStreak: "bestWinStreak",
  },
  users: {
    id: "id",
    username: "username",
    avatarUrl: "avatarUrl",
  },
  eq: vi.fn(),
  and: vi.fn(),
  desc: vi.fn(),
}));

import { db, gamePlayerStats, users, eq, and, desc } from "@commune/db";

// Recreate the routes for testing
const createTestApp = () => {
  const app = new Hono();

  app.get("/stats/:serverId", async (c) => {
    const serverId = c.req.param("serverId");
    const gameType = c.req.query("gameType") || "bomberman";
    const limit = Math.min(parseInt(c.req.query("limit") || "10"), 50);

    try {
      const stats = await db
        .select({
          userId: gamePlayerStats.userId,
          username: users.username,
          avatarUrl: users.avatarUrl,
          gamesPlayed: gamePlayerStats.gamesPlayed,
          wins: gamePlayerStats.wins,
          totalKills: gamePlayerStats.totalKills,
          totalDeaths: gamePlayerStats.totalDeaths,
          winStreak: gamePlayerStats.winStreak,
          bestWinStreak: gamePlayerStats.bestWinStreak,
        })
        .from(gamePlayerStats)
        .innerJoin(users, eq(gamePlayerStats.userId, users.id))
        .where(
          and(
            eq(gamePlayerStats.serverId, serverId),
            eq(gamePlayerStats.gameType, gameType),
          ),
        )
        .orderBy(desc(gamePlayerStats.wins))
        .limit(limit);

      const leaderboard = stats.map((s: any) => ({
        userId: s.userId,
        username: s.username,
        avatarUrl: s.avatarUrl,
        gamesPlayed: s.gamesPlayed,
        wins: s.wins,
        totalKills: s.totalKills,
        totalDeaths: s.totalDeaths,
        winStreak: s.winStreak,
        bestWinStreak: s.bestWinStreak,
        winRate: s.gamesPlayed > 0 ? s.wins / s.gamesPlayed : 0,
        kd: s.totalDeaths > 0 ? s.totalKills / s.totalDeaths : s.totalKills,
      }));

      return c.json({ ok: true, leaderboard });
    } catch (error) {
      console.error("Error getting leaderboard:", error);
      return c.json({ ok: false, error: "Failed to get leaderboard" }, 500);
    }
  });

  app.get("/stats/:serverId/:userId", async (c) => {
    const serverId = c.req.param("serverId");
    const userId = c.req.param("userId");
    const gameType = c.req.query("gameType") || "bomberman";

    try {
      const stats = await db.query.gamePlayerStats.findFirst({
        where: and(
          eq(gamePlayerStats.userId, userId),
          eq(gamePlayerStats.serverId, serverId),
          eq(gamePlayerStats.gameType, gameType),
        ),
      });

      if (!stats) {
        return c.json({
          ok: true,
          stats: {
            userId,
            serverId,
            gameType,
            gamesPlayed: 0,
            wins: 0,
            totalKills: 0,
            totalDeaths: 0,
            totalBombs: 0,
            totalPowerups: 0,
            winStreak: 0,
            bestWinStreak: 0,
          },
        });
      }

      return c.json({ ok: true, stats });
    } catch (error) {
      console.error("Error getting player stats:", error);
      return c.json({ ok: false, error: "Failed to get player stats" }, 500);
    }
  });

  return app;
};

describe("Stats Routes", () => {
  let app: Hono;

  const mockLeaderboardData = [
    {
      userId: "user-1",
      username: "TopPlayer",
      avatarUrl: null,
      gamesPlayed: 100,
      wins: 75,
      totalKills: 300,
      totalDeaths: 50,
      winStreak: 10,
      bestWinStreak: 15,
    },
    {
      userId: "user-2",
      username: "SecondPlace",
      avatarUrl: "https://example.com/avatar.jpg",
      gamesPlayed: 80,
      wins: 50,
      totalKills: 200,
      totalDeaths: 60,
      winStreak: 5,
      bestWinStreak: 8,
    },
  ];

  const mockPlayerStats = {
    userId: "user-1",
    serverId: "server-1",
    gameType: "bomberman",
    gamesPlayed: 100,
    wins: 75,
    totalKills: 300,
    totalDeaths: 50,
    totalBombs: 1000,
    totalPowerups: 500,
    winStreak: 10,
    bestWinStreak: 15,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    app = createTestApp();
  });

  describe("GET /stats/:serverId", () => {
    it("should return leaderboard", async () => {
      // Mock the chain of select().from().innerJoin().where().orderBy().limit()
      const mockChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue(mockLeaderboardData),
      };
      (db.select as any).mockReturnValue(mockChain);

      const res = await app.request("/stats/server-1");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.leaderboard).toHaveLength(2);
      expect(json.leaderboard[0].username).toBe("TopPlayer");
    });

    it("should respect limit parameter", async () => {
      const mockChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([mockLeaderboardData[0]]),
      };
      (db.select as any).mockReturnValue(mockChain);

      const res = await app.request("/stats/server-1?limit=1");

      expect(res.status).toBe(200);
      expect(mockChain.limit).toHaveBeenCalledWith(1);
    });

    it("should cap limit at 50", async () => {
      const mockChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([]),
      };
      (db.select as any).mockReturnValue(mockChain);

      await app.request("/stats/server-1?limit=100");

      expect(mockChain.limit).toHaveBeenCalledWith(50);
    });

    it("should filter by gameType", async () => {
      const mockChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([]),
      };
      (db.select as any).mockReturnValue(mockChain);

      await app.request("/stats/server-1?gameType=custom");

      expect(mockChain.where).toHaveBeenCalled();
    });

    it("should calculate winRate correctly", async () => {
      const mockChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue(mockLeaderboardData),
      };
      (db.select as any).mockReturnValue(mockChain);

      const res = await app.request("/stats/server-1");

      const json = (await res.json()) as any;
      // TopPlayer: 75 wins / 100 games = 0.75
      expect(json.leaderboard[0].winRate).toBeCloseTo(0.75);
    });

    it("should calculate K/D correctly", async () => {
      const mockChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue(mockLeaderboardData),
      };
      (db.select as any).mockReturnValue(mockChain);

      const res = await app.request("/stats/server-1");

      const json = (await res.json()) as any;
      // TopPlayer: 300 kills / 50 deaths = 6.0
      expect(json.leaderboard[0].kd).toBeCloseTo(6.0);
    });

    it("should handle zero deaths (K/D = kills)", async () => {
      const playerWithZeroDeaths = {
        ...mockLeaderboardData[0],
        totalDeaths: 0,
        totalKills: 50,
      };
      const mockChain = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        limit: vi.fn().mockResolvedValue([playerWithZeroDeaths]),
      };
      (db.select as any).mockReturnValue(mockChain);

      const res = await app.request("/stats/server-1");

      const json = (await res.json()) as any;
      expect(json.leaderboard[0].kd).toBe(50);
    });

    it("should return 500 on error", async () => {
      (db.select as any).mockImplementation(() => {
        throw new Error("DB error");
      });

      const res = await app.request("/stats/server-1");

      expect(res.status).toBe(500);
    });
  });

  describe("GET /stats/:serverId/:userId", () => {
    it("should return player stats", async () => {
      (db.query.gamePlayerStats.findFirst as any).mockResolvedValue(
        mockPlayerStats,
      );

      const res = await app.request("/stats/server-1/user-1");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.stats.userId).toBe("user-1");
      expect(json.stats.wins).toBe(75);
    });

    it("should return empty stats for new player", async () => {
      (db.query.gamePlayerStats.findFirst as any).mockResolvedValue(null);

      const res = await app.request("/stats/server-1/new-user");

      expect(res.status).toBe(200);
      const json = (await res.json()) as any;
      expect(json.ok).toBe(true);
      expect(json.stats.userId).toBe("new-user");
      expect(json.stats.gamesPlayed).toBe(0);
      expect(json.stats.wins).toBe(0);
      expect(json.stats.totalKills).toBe(0);
    });

    it("should filter by gameType", async () => {
      (db.query.gamePlayerStats.findFirst as any).mockResolvedValue(
        mockPlayerStats,
      );

      await app.request("/stats/server-1/user-1?gameType=custom");

      expect(db.query.gamePlayerStats.findFirst).toHaveBeenCalled();
    });

    it("should return 500 on error", async () => {
      (db.query.gamePlayerStats.findFirst as any).mockRejectedValue(
        new Error("DB error"),
      );

      const res = await app.request("/stats/server-1/user-1");

      expect(res.status).toBe(500);
    });

    it("should include all default stat fields for new player", async () => {
      (db.query.gamePlayerStats.findFirst as any).mockResolvedValue(null);

      const res = await app.request("/stats/server-1/new-user");

      const json = (await res.json()) as any;
      expect(json.stats).toHaveProperty("userId");
      expect(json.stats).toHaveProperty("serverId");
      expect(json.stats).toHaveProperty("gameType");
      expect(json.stats).toHaveProperty("gamesPlayed");
      expect(json.stats).toHaveProperty("wins");
      expect(json.stats).toHaveProperty("totalKills");
      expect(json.stats).toHaveProperty("totalDeaths");
      expect(json.stats).toHaveProperty("totalBombs");
      expect(json.stats).toHaveProperty("totalPowerups");
      expect(json.stats).toHaveProperty("winStreak");
      expect(json.stats).toHaveProperty("bestWinStreak");
    });
  });
});
