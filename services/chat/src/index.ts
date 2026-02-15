// Chat Service
// Handles messages, channels, and search for Commune

import { Hono } from "hono";
import { logger } from "hono/logger";
import { messageRoutes } from "./routes/message-routes";
import { channelRoutes } from "./routes/channel-routes";
import { searchRoutes } from "./routes/search-routes";
import { reactionRoutes } from "./routes/reaction-routes";
import { threadRoutes } from "./routes/thread-routes";
import { pinRoutes } from "./routes/pin-routes";
import { dmRoutes } from "./routes/dm-routes";
import { readStateRoutes } from "./routes/read-state-routes";
import { agentRoutes } from "./routes/agent-routes";
import { agentThreadRoutes } from "./routes/agent-thread-routes";

const app = new Hono();

// Middleware
app.use("*", logger());

// Health check
app.get("/health", (c) => c.json({ status: "ok", service: "chat" }));

// Internal API routes (called by Gateway)
app.route("/messages", messageRoutes);
app.route("/channels", channelRoutes);
app.route("/search", searchRoutes);
app.route("/reactions", reactionRoutes);
app.route("/threads", threadRoutes);
app.route("/pins", pinRoutes);
app.route("/dm", dmRoutes);
app.route("/read-state", readStateRoutes);
app.route("/agent", agentRoutes);
app.route("/agent-threads", agentThreadRoutes);

const port = process.env.PORT || 3001;

console.log(`Chat Service starting on port ${port}`);

export default {
  port,
  fetch: app.fetch,
};
