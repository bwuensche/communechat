// Stats Routes - Player statistics and leaderboards

import { Hono } from 'hono';
import { db, gamePlayerStats, users } from '@commune/db';
import { eq, and, desc } from 'drizzle-orm';
import type { LeaderboardEntry } from '@commune/types';

export const statsRoutes = new Hono();

/**
 * GET /stats/:serverId
 * Get leaderboard for a server
 */
statsRoutes.get('/:serverId', async (c) => {
  const serverId = c.req.param('serverId');
  const gameType = c.req.query('gameType') || 'bomberman';
  const limit = Math.min(parseInt(c.req.query('limit') || '10'), 50);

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
          eq(gamePlayerStats.gameType, gameType)
        )
      )
      .orderBy(desc(gamePlayerStats.wins))
      .limit(limit);

    const leaderboard: LeaderboardEntry[] = stats.map((s) => ({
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
    console.error('Error getting leaderboard:', error);
    return c.json({ ok: false, error: 'Failed to get leaderboard' }, 500);
  }
});

/**
 * GET /stats/:serverId/:userId
 * Get a specific player's stats
 */
statsRoutes.get('/:serverId/:userId', async (c) => {
  const serverId = c.req.param('serverId');
  const userId = c.req.param('userId');
  const gameType = c.req.query('gameType') || 'bomberman';

  try {
    const stats = await db.query.gamePlayerStats.findFirst({
      where: and(
        eq(gamePlayerStats.userId, userId),
        eq(gamePlayerStats.serverId, serverId),
        eq(gamePlayerStats.gameType, gameType)
      ),
    });

    if (!stats) {
      // Return default stats if player has never played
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
    console.error('Error getting player stats:', error);
    return c.json({ ok: false, error: 'Failed to get player stats' }, 500);
  }
});
