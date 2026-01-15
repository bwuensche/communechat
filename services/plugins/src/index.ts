// Plugins Service (F020b, F020c, F020d)
// Handles plugin registry, installation, storage management, and sandbox execution

import { Hono } from 'hono';
import { pluginRoutes } from './routes/plugin-routes';
import { storageRoutes } from './routes/storage-routes';
import { sandboxRoutes } from './routes/sandbox-routes';
import { initializeEnabledPlugins, shutdownAllSandboxes } from './services/sandbox-service';

const app = new Hono();

// Health check
app.get('/health', (c) => c.json({ status: 'ok', service: 'plugins' }));

// Mount plugin routes
app.route('/plugins', pluginRoutes);

// Mount storage routes (F020c)
app.route('/installed', storageRoutes);

// Mount sandbox routes (F020d) - internal routes for sandbox control
app.route('/sandbox', sandboxRoutes);

const port = process.env.PORT || 3003;

console.log(`Plugins Service starting on port ${port}`);

// F020d: Initialize sandboxes for enabled plugins on startup
// This is async and non-blocking - the service will be available immediately
initializeEnabledPlugins().catch((err) => {
  console.error('Failed to initialize plugin sandboxes:', err);
});

// Graceful shutdown handling
const shutdownHandler = async () => {
  console.log('Shutting down plugin sandboxes...');
  await shutdownAllSandboxes();
  process.exit(0);
};

process.on('SIGTERM', shutdownHandler);
process.on('SIGINT', shutdownHandler);

export default {
  port,
  fetch: app.fetch,
};
