// Game Service
// Handles real-time multiplayer games for Commune (Bomberman, etc.)

import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { mapRoutes } from './routes/map-routes';
import { statsRoutes } from './routes/stats-routes';
import { internalRoutes, setGameLoop } from './routes/internal-routes';
import { GameLoop } from './engine/game-loop';
import { sessionManager } from './sessions/session-manager';
import { mapLoader } from './maps/map-loader';

const app = new Hono();

// Middleware
app.use('*', logger());

// Health check
app.get('/health', (c) => c.json({
  status: 'ok',
  service: 'game',
  activeGames: sessionManager.getActiveGameCount(),
}));

// Public API routes
app.route('/maps', mapRoutes);
app.route('/stats', statsRoutes);

// Internal routes (called by Gateway)
app.route('/internal', internalRoutes);

// Initialize game loop
const gameLoop = new GameLoop();

// Wire up game loop with internal routes
setGameLoop(gameLoop);

// Load default maps and start the game loop
mapLoader.loadDefaultMaps().then(() => {
  gameLoop.start();
}).catch((error) => {
  console.error('Failed to load default maps:', error);
  gameLoop.start(); // Start anyway, maps may not be critical
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Received SIGTERM, shutting down gracefully...');
  gameLoop.stop();
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('Received SIGINT, shutting down gracefully...');
  gameLoop.stop();
  process.exit(0);
});

const port = process.env.PORT || 3005;

console.log(`Game Service starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
