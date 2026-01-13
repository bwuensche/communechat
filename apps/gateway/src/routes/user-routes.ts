// User API routes (F013 - for DM discovery)

import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { userSearchQuerySchema } from '@commune/utils';
import { db, users } from '@commune/db';
import { like, and, ne } from 'drizzle-orm';
import { authMiddleware } from '../middleware/auth-middleware';

const userRoutes = new Hono();

// All user routes require authentication
userRoutes.use('*', authMiddleware);

// GET /api/v1/users/search - Search users by username
// Used for starting DMs
userRoutes.get(
  '/search',
  zValidator('query', userSearchQuerySchema),
  async (c) => {
    const userId = c.get('userId');
    const { q, limit } = c.req.valid('query');

    try {
      // Search for users by username (case-insensitive)
      const results = await db
        .select({
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          status: users.status,
        })
        .from(users)
        .where(
          and(
            like(users.username, `%${q}%`),
            ne(users.id, userId) // Exclude the current user
          )
        )
        .limit(limit);

      return c.json({
        users: results.map((user) => ({
          id: user.id,
          username: user.username,
          displayName: user.displayName || user.username,
          avatarUrl: user.avatarUrl,
          status: user.status || 'offline',
        })),
      });
    } catch (error) {
      console.error('User search failed:', error);
      return c.json(
        { code: 'SEARCH_FAILED', message: 'Failed to search users' },
        500
      );
    }
  }
);

export { userRoutes };
