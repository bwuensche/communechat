// Commune API Gateway
// Entry point for the gateway service

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';

import { authRoutes } from './routes/auth-routes';
import { serverRoutes } from './routes/server-routes';
import { inviteRoutes } from './routes/invite-routes';
import { channelRoutes } from './routes/channel-routes';
import { messageRoutes } from './routes/message-routes';
import { roleRoutes } from './routes/role-routes';
import { voiceRoutes } from './routes/voice-routes';
import { presenceRoutes } from './routes/presence-routes';
import { fileRoutes } from './routes/file-routes';
import { searchRoutes } from './routes/search-routes';
import { threadRoutes } from './routes/thread-routes';
import { dmRoutes } from './routes/dm-routes';
import { userRoutes } from './routes/user-routes';
import { internalRoutes } from './routes/internal-routes';
import { cleanupDeletedServers } from './jobs/cleanup-deleted-servers';
import { startIdleDetection } from './jobs/idle-detection';
import { websocketHandler, upgradeToWebSocket, type WSData } from './ws/websocket-handler';

const app = new Hono();

// Middleware
app.use('*', logger());
app.use('*', cors());

// Global error handler - must be before routes
app.onError((err, c) => {
  console.error('Unhandled error:', err);
  return c.json(
    {
      code: 'INTERNAL_ERROR',
      message: process.env.NODE_ENV === 'production'
        ? 'An internal error occurred'
        : err.message,
    },
    500
  );
});

// Health check
app.get('/health', (c) => c.json({ status: 'ok' }));

// API routes
app.get('/api/v1', (c) => c.json({ message: 'Commune API v1' }));

// Internal routes (no auth - for service-to-service communication)
app.route('/api/v1/internal', internalRoutes);

// Auth routes
app.route('/api/v1/auth', authRoutes);

// Server routes
app.route('/api/v1/servers', serverRoutes);

// Invite routes
app.route('/api/v1/invites', inviteRoutes);

// Channel routes (mounted at root to support mixed paths)
app.route('/api/v1', channelRoutes);

// Message routes (mounted at root to support mixed paths)
app.route('/api/v1', messageRoutes);

// Role and member routes (mounted at root to support mixed paths)
app.route('/api/v1', roleRoutes);

// Voice routes (F006)
app.route('/api/v1', voiceRoutes);

// Presence routes (F008)
app.route('/api/v1', presenceRoutes);

// File routes (F009)
app.route('/api/v1', fileRoutes);

// Search routes (F010)
app.route('/api/v1', searchRoutes);

// Thread routes (F011)
app.route('/api/v1', threadRoutes);

// DM routes (F013)
app.route('/api/v1/dm', dmRoutes);

// User routes (F013 - for DM discovery)
app.route('/api/v1/users', userRoutes);

const port = process.env.PORT || 3000;

console.log(`Gateway starting on port ${port}`);

// Schedule cleanup job for soft-deleted servers (runs daily)
setInterval(
  () => {
    cleanupDeletedServers();
  },
  24 * 60 * 60 * 1000 // 24 hours
);

// Run cleanup once on startup
cleanupDeletedServers();

// Start idle detection background job (F008)
startIdleDetection();

// Export Bun server configuration with WebSocket support
export default {
  port,
  fetch: async (request: Request, server: any) => {
    // Check if this is a WebSocket upgrade request to /ws
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      // Authenticate and upgrade to WebSocket
      const wsData = await upgradeToWebSocket(request);

      if (!wsData) {
        return new Response('Unauthorized', { status: 401 });
      }

      const success = server.upgrade(request, {
        data: wsData,
      });

      if (success) {
        // Return undefined on successful upgrade (Bun requirement)
        return undefined;
      }

      return new Response('WebSocket upgrade failed', { status: 500 });
    }

    // Handle regular HTTP requests with Hono
    return app.fetch(request, server);
  },
  websocket: websocketHandler,
};
