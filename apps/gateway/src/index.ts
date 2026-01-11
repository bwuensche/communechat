// Commune API Gateway
// Entry point for the gateway service

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';

const app = new Hono();

// Middleware
app.use('*', logger());
app.use('*', cors());

// Health check
app.get('/health', (c) => c.json({ status: 'ok' }));

// API routes
app.get('/api/v1', (c) => c.json({ message: 'Commune API v1' }));

// TODO: Add routes
// - /api/v1/auth/*
// - /api/v1/servers/*
// - /api/v1/channels/*
// - /api/v1/messages/*

const port = process.env.PORT || 3000;

console.log(`Gateway starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
