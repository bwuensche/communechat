// Bots Service (Stub)
// Will be implemented when F023-F025 are started

import { Hono } from 'hono';

const app = new Hono();

app.get('/health', (c) => c.json({ status: 'ok', service: 'bots', note: 'stub implementation' }));

const port = process.env.PORT || 3004;

console.log(`Bots Service (stub) starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
