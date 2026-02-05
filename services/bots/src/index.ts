// Bots Service - F024a: Webhook-based bot framework

import { Hono } from "hono";
import { botRoutes } from "./routes/bot-routes";
import { triggerService } from "./services/trigger-service";

const app = new Hono();

// Health check
app.get("/health", (c) => c.json({ status: "ok", service: "bots" }));

// Bot CRUD routes
app.route("/", botRoutes);

const port = process.env.PORT || 3004;

console.log(`Bots Service starting on port ${port}`);

// Start trigger service after a brief delay to let DB connections initialize
setTimeout(() => {
  triggerService.start().catch((err) => {
    console.error("[bots] Failed to start trigger service:", err);
  });
}, 1000);

export default {
  port,
  fetch: app.fetch,
};
