// Plugins Service (F021b, F021c, F021d, F021e, F021f)
// Handles plugin registry, installation, storage, sandbox execution, event routing, and UI registration

import { Hono } from 'hono';
import { pluginRoutes } from './routes/plugin-routes';
import { storageRoutes } from './routes/storage-routes';
import { sandboxRoutes } from './routes/sandbox-routes';
import { eventRoutes } from './routes/event-routes';
import { uiRoutes } from './routes/ui-routes';
import { initializeEnabledPlugins, shutdownAllSandboxes } from './services/sandbox-service';
import { initializeEventRouter, shutdownEventRouter } from './services/event-router';

const app = new Hono();

// Health check
app.get('/health', (c) => c.json({ status: 'ok', service: 'plugins' }));

// Mount plugin routes
app.route('/plugins', pluginRoutes);

// Mount storage routes (F021c)
app.route('/installed', storageRoutes);

// Mount sandbox routes (F021d) - internal routes for sandbox control
app.route('/sandbox', sandboxRoutes);

// Mount event routes (F021e) - internal routes for event routing debugging
app.route('/events', eventRoutes);

// Mount UI routes (F021f) - internal routes for command/panel management
app.route('/ui', uiRoutes);

const port = process.env.PORT || 3003;

console.log(`Plugins Service starting on port ${port}`);

// F021d/F021e: Initialize event router and sandboxes for enabled plugins on startup
// This is async and non-blocking - the service will be available immediately
(async () => {
  try {
    // Initialize event router first
    await initializeEventRouter();
    // Then initialize sandboxes (which will register with event router)
    await initializeEnabledPlugins();
  } catch (err) {
    console.error('Failed to initialize plugins:', err);
  }
})();

// Graceful shutdown handling
const shutdownHandler = async () => {
  console.log('Shutting down plugin service...');
  await shutdownAllSandboxes();
  await shutdownEventRouter();
  process.exit(0);
};

process.on('SIGTERM', shutdownHandler);
process.on('SIGINT', shutdownHandler);

export default {
  port,
  fetch: app.fetch,
};
