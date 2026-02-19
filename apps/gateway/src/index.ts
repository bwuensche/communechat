// Commune API Gateway
// Entry point for the gateway service

import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";

import { authRoutes } from "./routes/auth-routes";
import { serverRoutes } from "./routes/server-routes";
import { inviteRoutes } from "./routes/invite-routes";
import { channelRoutes } from "./routes/channel-routes";
import { messageRoutes } from "./routes/message-routes";
import { roleRoutes } from "./routes/role-routes";
import { voiceRoutes } from "./routes/voice-routes";
import { streamRoutes } from "./routes/stream-routes";
import { presenceRoutes } from "./routes/presence-routes";
import { fileRoutes } from "./routes/file-routes";
import { searchRoutes } from "./routes/search-routes";
import { threadRoutes } from "./routes/thread-routes";
import { pinRoutes } from "./routes/pin-routes";
import { dmRoutes } from "./routes/dm-routes";
import { userRoutes } from "./routes/user-routes";
import { auditRoutes } from "./routes/audit-routes";
import { default as adminRoutes } from "./routes/admin-routes"; // F020: Global Admin System
import { soundboardRoutes } from "./routes/soundboard-routes";
import { messageStreamRoutes } from "./routes/message-stream-routes"; // Message streaming API
import { botRoutes } from "./routes/bot-routes"; // F024a: Bot Framework
import { feedbackRoutes, adminFeedbackRoutes } from "./routes/feedback-routes"; // F031: Bug Reports & Feature Requests
import { readStateRoutes } from "./routes/read-state-routes"; // F035: Unread Messages Separator
import { agentRoutes } from "./routes/agent-routes"; // F038: Agent-Tailored APIs
import { agentProfileRoutes } from "./routes/agent-profile-routes"; // F045a: Agent Profile CRUD
import { tokenRoutes } from "./routes/token-routes"; // F045b: API Token Management
import { agentStatusRoutes } from "./routes/agent-status-routes"; // F045c: Agent Status + Activity
import { artifactRoutes } from "./routes/artifact-routes"; // F045d: Artifacts System
import { cleanupOldEvents as cleanupOldActivityEvents } from "./services/activity-service";
import { internalRoutes } from "./routes/internal-routes";
import { livekitWebhookRoutes } from "./routes/livekit-webhook-routes";
import { cleanupDeletedServers } from "./jobs/cleanup-deleted-servers";
import { cleanupOrphanedFiles } from "./jobs/cleanup-orphaned-files";
import { startPermissionProjectionMonitor } from "./jobs/permission-projection-monitor";
import { cleanupOldAuditLogs } from "./services/audit-service";
import { startIdleDetection } from "./jobs/idle-detection";
import { websocketHandler, upgradeToWebSocket } from "./ws/websocket-handler";
import { securityHeaders } from "./middleware/security-middleware";
import { csrfMiddleware } from "./middleware/csrf-middleware";

const app = new Hono();

// Security: Parse allowed origins from environment
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim());

// Middleware
app.use("*", logger());
app.use(
  "*",
  cors({
    origin: (origin) => {
      // Allow requests with no origin (like mobile apps, curl, etc.)
      if (!origin) return null;
      // Check if origin is in allowed list
      if (ALLOWED_ORIGINS.includes(origin)) return origin;
      return null;
    },
    credentials: true,
    allowMethods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "X-Auth-Token",
      "X-Refresh-Token",
      "X-CSRF-Token",
    ],
    exposeHeaders: ["Content-Length", "X-Request-Id"],
    maxAge: 86400, // 24 hours
  }),
);
app.use("*", securityHeaders);
app.use("*", csrfMiddleware);

// Global error handler - must be before routes
app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json(
    {
      code: "INTERNAL_ERROR",
      message:
        process.env.NODE_ENV === "production"
          ? "An internal error occurred"
          : err.message,
    },
    500,
  );
});

// Health check
app.get("/health", (c) => c.json({ status: "ok" }));

// API routes
app.get("/api/v1", (c) => c.json({ message: "Commune API v1" }));

// Internal routes (no auth - for service-to-service communication)
app.route("/api/v1/internal", internalRoutes);

// Webhook routes (authenticated via signature, not user auth)
app.route("/api/v1/webhooks", livekitWebhookRoutes);

// Auth routes
app.route("/api/v1/auth", authRoutes);

// Server routes
app.route("/api/v1/servers", serverRoutes);

// Invite routes
app.route("/api/v1/invites", inviteRoutes);

// Channel routes (mounted at root to support mixed paths)
app.route("/api/v1", channelRoutes);

// Message routes (mounted at root to support mixed paths)
app.route("/api/v1", messageRoutes);

// Message streaming routes
app.route("/api/v1", messageStreamRoutes);

// Role and member routes (mounted at root to support mixed paths)
app.route("/api/v1", roleRoutes);

// Voice routes (F006)
app.route("/api/v1", voiceRoutes);

// Stream routes (F014)
app.route("/api/v1", streamRoutes);

// Presence routes (F008)
app.route("/api/v1", presenceRoutes);

// File routes (F009)
app.route("/api/v1", fileRoutes);

// Search routes (F010)
app.route("/api/v1", searchRoutes);

// Thread routes (F011)
app.route("/api/v1", threadRoutes);

// Pin routes (F016)
app.route("/api/v1", pinRoutes);

// DM routes (F013)
app.route("/api/v1/dm", dmRoutes);

// User routes (F013 - for DM discovery)
app.route("/api/v1/users", userRoutes);

// Audit log routes (F017)
app.route("/api/v1", auditRoutes);

// Admin feedback routes (F031) - Admin management of reports
// NOTE: Must be mounted BEFORE general admin routes (more specific path first)
app.route("/api/v1/admin/feedback", adminFeedbackRoutes);

// Admin routes (F020) - Protected by globalAdminMiddleware
app.route("/api/v1/admin", adminRoutes);

// Soundboard routes (F027)
app.route("/api/v1", soundboardRoutes);

// Read state routes (F035) - Unread messages separator
app.route("/api/v1", readStateRoutes);

// Bot routes (F024a) - Bot framework
app.route("/api/v1", botRoutes);

// Feedback routes (F031) - User routes for submitting reports
app.route("/api/v1/feedback", feedbackRoutes);

// Agent API routes (F038) - Agent-tailored endpoints
app.route("/api/v1", agentRoutes);

// Agent profile routes (F045a) - Agent CRUD and server settings
app.route("/api/v1", agentProfileRoutes);

// Token routes (F045b) - API token management
app.route("/api/v1", tokenRoutes);

// Agent status + activity routes (F045c)
app.route("/api/v1", agentStatusRoutes);

// Artifact routes (F045d) - Agent-produced artifacts
app.route("/api/v1", artifactRoutes);

// Dev-only API metadata endpoint — serves JSON manifest + HTML docs
if (process.env.NODE_ENV !== "production") {
  let cachedManifest: any = null;
  let cachedHtml: string = "";

  const loadApiMeta = async () => {
    if (cachedManifest) return;
    try {
      const { generateManifest, formatHtml } =
        await import("../../../scripts/api-tool");
      cachedManifest = await generateManifest();
      cachedHtml = formatHtml(cachedManifest);
    } catch (e) {
      console.warn("Could not load API metadata:", e);
    }
  };

  app.get("/api/v1/_meta", async (c) => {
    await loadApiMeta();
    if (!cachedManifest)
      return c.json({ error: "Manifest not available" }, 500);
    return c.json(cachedManifest);
  });

  app.get("/api/v1/_meta/docs", async (c) => {
    await loadApiMeta();
    if (!cachedHtml) return c.text("Docs not available", 500);
    return c.html(cachedHtml);
  });
}

const port = process.env.PORT || 3000;

console.log(`Gateway starting on port ${port}`);

// Schedule cleanup job for soft-deleted servers (runs daily)
setInterval(
  () => {
    cleanupDeletedServers();
  },
  24 * 60 * 60 * 1000, // 24 hours
);

// Run cleanup once on startup
cleanupDeletedServers();

// Start idle detection background job (F008)
startIdleDetection();

// Schedule audit log cleanup job (F017 - runs daily)
setInterval(
  async () => {
    const deleted = await cleanupOldAuditLogs(90);
    if (deleted > 0) {
      console.log(
        `Audit log cleanup: deleted ${deleted} entries older than 90 days`,
      );
    }
  },
  24 * 60 * 60 * 1000, // 24 hours
);

// Run audit log cleanup once on startup
cleanupOldAuditLogs(90).then((deleted) => {
  if (deleted > 0) {
    console.log(`Initial audit log cleanup: deleted ${deleted} entries`);
  }
});

// Schedule orphaned file cleanup job (runs every 6 hours)
setInterval(
  () => {
    cleanupOrphanedFiles();
  },
  6 * 60 * 60 * 1000, // 6 hours
);

// Run orphaned file cleanup once on startup
cleanupOrphanedFiles();

// Schedule activity event cleanup job (F045c - runs daily, deletes events older than 30 days)
setInterval(
  async () => {
    const deleted = await cleanupOldActivityEvents(30);
    if (deleted > 0) {
      console.log(
        `Activity event cleanup: deleted ${deleted} entries older than 30 days`,
      );
    }
  },
  24 * 60 * 60 * 1000, // 24 hours
);

// Run activity event cleanup once on startup
cleanupOldActivityEvents(30).then((deleted) => {
  if (deleted > 0) {
    console.log(`Initial activity event cleanup: deleted ${deleted} entries`);
  }
});

// Start projection freshness monitor (F047)
startPermissionProjectionMonitor();

// Export Bun server configuration with WebSocket support
export default {
  port,
  fetch: async (request: Request, server: any) => {
    // Check if this is a WebSocket upgrade request to /ws
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      // Security: Validate WebSocket origin
      const origin = request.headers.get("origin");
      if (origin && !ALLOWED_ORIGINS.includes(origin)) {
        console.warn(
          `WebSocket connection rejected: unauthorized origin ${origin}`,
        );
        return new Response("Forbidden: Invalid origin", { status: 403 });
      }

      // Authenticate and upgrade to WebSocket
      const wsData = await upgradeToWebSocket(request);

      if (!wsData) {
        return new Response("Unauthorized", { status: 401 });
      }

      const success = server.upgrade(request, {
        data: wsData,
      });

      if (success) {
        // Return undefined on successful upgrade (Bun requirement)
        return undefined;
      }

      return new Response("WebSocket upgrade failed", { status: 500 });
    }

    // Handle regular HTTP requests with Hono
    return app.fetch(request, server);
  },
  websocket: websocketHandler,
};
