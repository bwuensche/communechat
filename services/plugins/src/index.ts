// Plugins Service (F020b, F020c)
// Handles plugin registry, installation, and storage management

import { Hono } from 'hono';
import { pluginRoutes } from './routes/plugin-routes';
import { storageRoutes } from './routes/storage-routes';

const app = new Hono();

// Health check
app.get('/health', (c) => c.json({ status: 'ok', service: 'plugins' }));

// Mount plugin routes
app.route('/plugins', pluginRoutes);

// Mount storage routes (F020c)
app.route('/installed', storageRoutes);

const port = process.env.PORT || 3003;

console.log(`Plugins Service starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
