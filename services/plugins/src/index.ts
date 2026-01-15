// Plugins Service (F020b)
// Handles plugin registry and installation management

import { Hono } from 'hono';
import { pluginRoutes } from './routes/plugin-routes';

const app = new Hono();

// Health check
app.get('/health', (c) => c.json({ status: 'ok', service: 'plugins' }));

// Mount plugin routes
app.route('/plugins', pluginRoutes);

const port = process.env.PORT || 3003;

console.log(`Plugins Service starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
