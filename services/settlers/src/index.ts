// Settlers of Mars Service
// Turn-based multiplayer Settlers of Catan adaptation for Commune

import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { sessionManager } from './sessions/session-manager';
import { internalRoutes } from './routes/internal-routes';

const app = new Hono();

// Middleware
app.use('*', logger());

// Health check
app.get('/health', (c) => c.json({
  status: 'ok',
  service: 'settlers',
  activeGames: sessionManager.getActiveGameCount(),
}));

// Internal routes (called by Gateway)
app.route('/internal', internalRoutes);

// Start cleanup interval for expired games and disconnected players
sessionManager.startCleanup();

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Received SIGTERM, shutting down gracefully...');
  sessionManager.stopCleanup();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('Received SIGINT, shutting down gracefully...');
  sessionManager.stopCleanup();
  process.exit(0);
});

const port = process.env.PORT || 3006;

console.log(`Settlers of Mars Service starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
