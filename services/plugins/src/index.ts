// Plugins Service (Stub)
// Will be implemented when F020-F022 are started

import { Hono } from 'hono';

const app = new Hono();

app.get('/health', (c) => c.json({ status: 'ok', service: 'plugins', note: 'stub implementation' }));

const port = process.env.PORT || 3003;

console.log(`Plugins Service (stub) starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
