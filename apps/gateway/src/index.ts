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
import { cleanupDeletedServers } from './jobs/cleanup-deleted-servers';

const app = new Hono();

// Middleware
app.use('*', logger());
app.use('*', cors());

// Health check
app.get('/health', (c) => c.json({ status: 'ok' }));

// API routes
app.get('/api/v1', (c) => c.json({ message: 'Commune API v1' }));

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

export default {
  port,
  fetch: app.fetch,
};
