// Commune API Gateway
// Entry point for the gateway service

import { setupLogging } from "@commune/utils/logger";
await setupLogging();

import { Hono } from "hono";
import { cors } from "hono/cors";
import { honoLogger } from "@logtape/hono";
import { requestContextMiddleware } from "@commune/gateway-shared";

import { authRoutes } from "./modules/auth/routes";
import { serverRoutes } from "./modules/servers/routes";
import { inviteRoutes } from "./modules/invites/routes";
import { channelRoutes } from "./modules/channels/routes";
import { messageRoutes } from "./modules/messages/routes";
import { roleRoutes } from "./modules/roles/routes";
import { voiceRoutes } from "./modules/voice/routes";
import { presenceRoutes } from "./modules/presence/routes";
import { fileRoutes } from "./modules/files/routes";
import { searchRoutes } from "./modules/search/routes";
import { threadRoutes } from "./modules/threads/routes";
import { pinRoutes } from "./modules/pins/routes";
import { dmRoutes } from "./modules/dms/routes";
import { userRoutes } from "./modules/users/routes";
import { soundboardRoutes } from "./modules/soundboard/routes";
import { messageStreamRoutes } from "./modules/messages/stream-routes"; // Message streaming API
import { sseStreamRoutes } from "./modules/messages/sse-stream-routes"; // SSE component streaming (F050)
import { feedbackRoutes } from "./modules/feedback/routes"; // F031: Bug Reports & Feature Requests
import { readStateRoutes } from "./modules/read-state/routes"; // F035: Unread Messages Separator
import { avatarRoutes } from "./modules/avatars/routes"; // Avatar/icon proxy
import { agentRoutes } from "./modules/agents/routes"; // F038: Agent-Tailored APIs
import { agentProfileRoutes } from "./modules/agents/profile-routes"; // F045a: Agent Profile CRUD
import { agentAvatarRoutes } from "./modules/agents/avatar-routes"; // F066: Agent Avatar Upload
import { agentBindingRoutes } from "./modules/agents/binding-routes"; // F060: Agent Binding CRUD
import { tokenRoutes } from "./modules/tokens/routes"; // F045b: API Token Management
import { agentStatusRoutes } from "./modules/agents/status-routes"; // F045c: Agent Status + Activity
import { artifactRoutes } from "./modules/agents/artifact-routes"; // F045d: Artifacts System
import { auditRoutes } from "./modules/admin/routes"; // F017: Audit Logs
import { cleanupOldEvents as cleanupOldActivityEvents } from "./modules/agents/activity-service";
import { cleanupOldAuditLogs } from "./modules/admin/audit-service";
import {
  cleanupOldMessageNonces,
  cleanupOrphanedMessageNonces,
  DEFAULT_NONCE_RETENTION_DAYS,
} from "./jobs/cleanup-old-message-nonces";
import { livekitWebhookRoutes } from "./modules/voice/webhook-routes";
import { webhookManagementRoutes } from "./modules/webhooks/routes"; // F057: Inbound Webhooks
import { webhookIngestRoutes } from "./modules/webhooks/ingest-routes"; // F057: Webhook ingest
import { devRoutes } from "./modules/dev/routes"; // Phase 0 commune-cli: env-gated bootstrap endpoint
import { metaRoutes, setRouteHash } from "./modules/meta/routes";
import { computeRouteHash } from "./meta/route-hash";
import { resolveDevBootstrapSecret } from "./platform/dev-secret";
import { cleanupOldDeliveries } from "./modules/webhooks/ingest-service"; // F057: Delivery cleanup
import { cleanupDeletedServers } from "./jobs/cleanup-deleted-servers";
import { cleanupOrphanedFiles } from "./jobs/cleanup-orphaned-files";
import { startPermissionProjectionMonitor } from "./jobs/permission-projection-monitor";
import { startIdleDetection } from "./jobs/idle-detection";
import {
  websocketHandler,
  upgradeToWebSocket,
  setWsMetricsCounter,
} from "./ws/websocket-handler";
import { getStats as getWsStats } from "./ws/connection-manager";
import { startRateLimiterSweep } from "./ws/rate-limiter";
import { setPubsubMetricsCounter } from "./platform/pubsub";
import { setAuthMetricsCounter } from "./modules/auth/service";
import { setMessagesMetrics } from "./modules/messages/service";
import { setFileMetrics } from "./modules/files/service";
import { setSearchMetrics } from "./modules/search/service";
import { setAgentMemoryMetrics } from "./modules/agents/memory-service";
import {
  setArtifactSaveMetrics,
  setArtifactContentBytesMetrics,
} from "./modules/agents/artifact-service";
import {
  setArtifactLockMetrics,
  setArtifactLockDurationMetrics,
} from "./modules/agents/artifact-lock-redis";
import {
  setWhiteboardMetrics,
  startWhiteboardGc,
} from "./modules/whiteboard/realtime-service";
import { setDmsMetrics } from "./modules/dms/service";
import { setPresenceMetrics } from "./modules/presence/service";
import { setJobMetrics as setCleanupDeletedServersMetrics } from "./jobs/cleanup-deleted-servers";
import { setJobMetrics as setCleanupOrphanedFilesMetrics } from "./jobs/cleanup-orphaned-files";
import { setJobMetrics as setIdleDetectionMetrics } from "./jobs/idle-detection";
import { setJobMetrics as setPermissionProjectionMetrics } from "./jobs/permission-projection-monitor";
import {
  createMetrics,
  setRateLimitMetricsCounter,
  setPasswordMetricsCounters,
} from "@commune/gateway-shared";
import { securityHeaders } from "./platform/security-headers";
import { csrfMiddleware } from "./platform/csrf";
import { authGate, markPublic } from "./platform/auth-gate";
import { withRequestCache } from "./platform/request-cache";
import { log, jobLog } from "./platform/logger";
import { bodyLimit } from "./platform/body-limit";
import { healthRoutes } from "./platform/health";
import { installShutdownHandlers } from "./platform/graceful-shutdown";

// F059: Prometheus metrics
const {
  httpTimingMiddleware,
  metricsRoutes,
  pubsubEventsTotal,
  wsMessagesTotal,
  authLoginFailuresTotal,
  messagesTotal,
  filesUploadedTotal,
  filesUploadSizeBytes,
  searchQueriesTotal,
  searchDurationSeconds,
  dmMessagesTotal,
  presenceUpdatesTotal,
  rateLimitHitsTotal,
  agentMemoryOpsTotal,
  artifactSaveTotal,
  artifactLockEventsTotal,
  artifactContentBytes,
  artifactLockDurationSeconds,
  whiteboardOpsTotal,
  whiteboardOpBytes,
  whiteboardActiveDocs,
  whiteboardSnapshotTotal,
  whiteboardSnapshotDurationSeconds,
  whiteboardCoordinatorEventsTotal,
  passwordHashSaturatedTotal,
  passwordHashQueueTimeoutTotal,
  jobsCompletedTotal,
  jobsFailedTotal,
  jobsDurationSeconds,
} = createMetrics({
  prefix: "commune",
  buildInfo: {
    version: process.env.npm_package_version || "dev",
    gitCommit: process.env.GIT_COMMIT || "dev",
  },
  getWsStats,
});

// Inject counters into modules (avoids circular deps)
setPubsubMetricsCounter(pubsubEventsTotal);
setWsMetricsCounter(wsMessagesTotal);
setAuthMetricsCounter(authLoginFailuresTotal);
setMessagesMetrics(messagesTotal);
setFileMetrics(filesUploadedTotal, filesUploadSizeBytes);
setSearchMetrics(searchQueriesTotal, searchDurationSeconds);
setDmsMetrics(dmMessagesTotal);
setPresenceMetrics(presenceUpdatesTotal);
setRateLimitMetricsCounter(rateLimitHitsTotal);
setPasswordMetricsCounters({
  saturated: passwordHashSaturatedTotal,
  timedOut: passwordHashQueueTimeoutTotal,
});
setAgentMemoryMetrics(agentMemoryOpsTotal);
setArtifactSaveMetrics(artifactSaveTotal);
setArtifactLockMetrics(artifactLockEventsTotal);
setArtifactContentBytesMetrics(artifactContentBytes);
setArtifactLockDurationMetrics(artifactLockDurationSeconds);
setWhiteboardMetrics({
  ops: whiteboardOpsTotal,
  opBytes: whiteboardOpBytes,
  snapshots: whiteboardSnapshotTotal,
  snapshotDuration: whiteboardSnapshotDurationSeconds,
  coordinatorEvents: whiteboardCoordinatorEventsTotal,
  activeDocs: whiteboardActiveDocs,
});
const jobMetrics = {
  completed: jobsCompletedTotal,
  failed: jobsFailedTotal,
  duration: jobsDurationSeconds,
};
setCleanupDeletedServersMetrics(jobMetrics);
setCleanupOrphanedFilesMetrics(jobMetrics);
setIdleDetectionMetrics(jobMetrics);
setPermissionProjectionMetrics(jobMetrics);

// Security: Parse allowed origins from environment
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "http://localhost:5173")
  .split(",")
  .map((o) => o.trim());

// Build the app with chained route definitions to preserve types for hono/client RPC
const app = new Hono()
  // Middleware
  .use("*", async (_c, next) => withRequestCache(() => next()))
  .use("*", httpTimingMiddleware)
  .use("*", honoLogger({ category: ["commune", "gateway", "http"] }))
  .use("*", bodyLimit())
  .use(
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
        "X-Refresh-Token",
        "X-CSRF-Token",
      ],
      exposeHeaders: ["Content-Length", "X-Request-Id"],
      maxAge: 86400, // 24 hours
    }),
  )
  .use("*", requestContextMiddleware)
  .use("*", securityHeaders)
  .use("*", csrfMiddleware)
  .use("*", authGate)
  // Global error handler
  .onError((err, c) => {
    log.error("Unhandled error", {
      error: err,
      method: c.req.method,
      path: c.req.path,
    });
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
  })
  // Health check routes (public) - deep checks for PostgreSQL, Redis, S3
  .route("", healthRoutes)
  // Prometheus metrics (public, VPN-restricted at Traefik level) - F059
  .route("", metricsRoutes)
  // API routes (public)
  .get("/api/v1", markPublic(), (c) => c.json({ message: "Commune API v1" }))
  // Webhook routes (authenticated via signature, not user auth)
  .route("/api/v1/webhooks", livekitWebhookRoutes)
  // Avatar/icon proxy routes (public, cached)
  .route("/api/v1", avatarRoutes)
  // Auth routes
  .route("/api/v1/auth", authRoutes)
  // Server routes
  .route("/api/v1/servers", serverRoutes)
  // Invite routes
  .route("/api/v1/invites", inviteRoutes)
  // Phase 0 commune-cli: env-gated bootstrap routes for local dev. Mounted
  // UNCONDITIONALLY so it wins prefix precedence over the /api/v1 catch-alls
  // below (channelRoutes etc. use `.use("*", authMiddleware)` which would
  // otherwise intercept). The handler short-circuits with 404 when
  // DEV_BOOTSTRAP_TOKEN is unset, preserving the "invisible in production"
  // property. Still CSRF-exempt via apps/gateway/src/platform/csrf.ts.
  .route("/api/v1/dev", devRoutes)
  // Route-drift handshake endpoint (Phase 4.1). Mounted here for the same
  // reason as /api/v1/dev — the /api/v1 catch-alls below would otherwise
  // intercept /api/v1/meta/version. The hash ref is populated post-chain.
  .route("/api/v1/meta", metaRoutes)
  // Channel routes (mounted at root to support mixed paths)
  .route("/api/v1", channelRoutes)
  // Message routes (mounted at root to support mixed paths)
  .route("/api/v1", messageRoutes)
  // Message streaming routes
  .route("/api/v1", messageStreamRoutes)
  // SSE component streaming routes (F050)
  .route("/api/v1", sseStreamRoutes)
  // Role and member routes (mounted at root to support mixed paths)
  .route("/api/v1", roleRoutes)
  // Voice routes (F006)
  .route("/api/v1", voiceRoutes)
  // Presence routes (F008)
  .route("/api/v1", presenceRoutes)
  // File routes (F009)
  .route("/api/v1", fileRoutes)
  // Search routes (F010)
  .route("/api/v1", searchRoutes)
  // Thread routes (F011)
  .route("/api/v1", threadRoutes)
  // Pin routes (F016)
  .route("/api/v1", pinRoutes)
  // DM routes (F013)
  .route("/api/v1/dm", dmRoutes)
  // User routes (F013 - for DM discovery)
  .route("/api/v1/users", userRoutes)
  // Soundboard routes (F027)
  .route("/api/v1", soundboardRoutes)
  // Read state routes (F035) - Unread messages separator
  .route("/api/v1", readStateRoutes)
  // Feedback routes (F031) - User routes for submitting reports
  .route("/api/v1/feedback", feedbackRoutes)
  // Agent API routes (F038) - Agent-tailored endpoints
  .route("/api/v1", agentRoutes)
  // Agent profile routes (F045a) - Agent CRUD and server settings
  .route("/api/v1", agentProfileRoutes)
  // Agent avatar upload (F066)
  .route("/api/v1", agentAvatarRoutes)
  // Agent binding routes (F060) - Agent-to-conversation binding CRUD
  .route("/api/v1", agentBindingRoutes)
  // Token routes (F045b) - API token management
  .route("/api/v1", tokenRoutes)
  // Agent status + activity routes (F045c)
  .route("/api/v1", agentStatusRoutes)
  // Artifact routes (F045d) - Agent-produced artifacts
  .route("/api/v1", artifactRoutes)
  // Audit log routes (F017) - Server-scoped audit logs
  .route("/api/v1", auditRoutes)
  // Webhook management routes (F057) - CRUD for inbound webhooks
  .route("/api/v1", webhookManagementRoutes)
  // Webhook ingest routes (F057) - Public endpoint for external services
  .route("/api/v1/webhooks", webhookIngestRoutes);

// Compute the route hash from the fully-built app.routes registry and
// feed it to the meta module so `/api/v1/meta/version` serves the real
// value. See apps/gateway/src/meta/route-hash.ts for the drift story.
setRouteHash(computeRouteHash(app));

// Export the app type for hono/client RPC (type-only, never bundled into frontend)
export type AppType = typeof app;

// Resolve the dev-bootstrap secret (env > .commune-cli/dev-secret file > generated)
// and populate `process.env.DEV_BOOTSTRAP_TOKEN` so `modules/dev/routes.ts` (which
// re-reads the env var on every request) can gate on it. Hard no-op in production.
const devSecret = resolveDevBootstrapSecret(log);
if (devSecret && !process.env.DEV_BOOTSTRAP_TOKEN) {
  process.env.DEV_BOOTSTRAP_TOKEN = devSecret.value;
}

if (process.env.DEV_BOOTSTRAP_TOKEN) {
  log.info("Dev bootstrap routes active (DEV_BOOTSTRAP_TOKEN is set)");
}

// Dev-only API metadata endpoint — serves JSON manifest + HTML docs
if (process.env.NODE_ENV !== "production") {
  let cachedManifest: unknown = null;
  let cachedHtml: string = "";

  const loadApiMeta = async () => {
    if (cachedManifest) return;
    try {
      const apiToolPath = "../../../scripts/api-tool" as string;
      const { generateManifest, formatHtml } = await import(apiToolPath);
      cachedManifest = await generateManifest();
      cachedHtml = formatHtml(cachedManifest);
    } catch (e) {
      log.warn("Could not load API metadata", { error: e });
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

// Install graceful shutdown handlers (SIGTERM, SIGINT)
installShutdownHandlers();

log.info("Gateway starting", { port });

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
      jobLog.info("Activity event cleanup completed", {
        deleted,
        maxAgeDays: 30,
      });
    }
  },
  24 * 60 * 60 * 1000, // 24 hours
);

// Run activity event cleanup once on startup
cleanupOldActivityEvents(30).then((deleted) => {
  if (deleted > 0) {
    jobLog.info("Initial activity event cleanup completed", { deleted });
  }
});

// Schedule audit log cleanup job (F017/F056 - runs daily, deletes entries older than 90 days)
setInterval(
  async () => {
    const deleted = await cleanupOldAuditLogs(90);
    if (deleted > 0) {
      jobLog.info("Audit log cleanup completed", {
        deleted,
        retentionDays: 90,
      });
    }
  },
  24 * 60 * 60 * 1000, // 24 hours
);

// Run audit log cleanup once on startup
cleanupOldAuditLogs(90).then((deleted) => {
  if (deleted > 0) {
    jobLog.info("Initial audit log cleanup completed", { deleted });
  }
});

// Schedule webhook delivery cleanup job (F057 - runs daily, deletes deliveries older than 7 days)
setInterval(
  async () => {
    const deleted = await cleanupOldDeliveries(7);
    if (deleted > 0) {
      jobLog.info("Webhook delivery cleanup completed", {
        deleted,
        retentionDays: 7,
      });
    }
  },
  24 * 60 * 60 * 1000, // 24 hours
);

// Run webhook delivery cleanup once on startup
cleanupOldDeliveries(7).then((deleted) => {
  if (deleted > 0) {
    jobLog.info("Initial webhook delivery cleanup completed", { deleted });
  }
});

// F062: Schedule message nonce cleanup (runs daily — TTL sweep + orphan sweep)
setInterval(
  async () => {
    await cleanupOldMessageNonces(DEFAULT_NONCE_RETENTION_DAYS);
    await cleanupOrphanedMessageNonces();
  },
  24 * 60 * 60 * 1000, // 24 hours
);

// Run message nonce cleanup once on startup (off the hot path via Promise)
cleanupOldMessageNonces(DEFAULT_NONCE_RETENTION_DAYS)
  .then(() => cleanupOrphanedMessageNonces())
  .catch((error) => {
    jobLog.warn("Initial message nonce cleanup failed", { error });
  });

// Start projection freshness monitor (F047)
startPermissionProjectionMonitor();

// WS-002: start the per-user rate-limiter idle-state sweep so the in-memory
// Map evicts entries for users who have stopped sending messages. Runs every
// 60s; entries idle for >5 min are dropped.
startRateLimiterSweep();

// F066: GC inactive Y.Doc replicas on this gateway. Drops docs with zero
// subscribers after 5 min and releases the coordinator lease so peers can
// re-elect. Runs every 60s.
startWhiteboardGc();

// Start embedding worker for vector search (F051)
import("./modules/embeddings/embedding-worker")
  .then((mod) => mod.startEmbeddingWorker())
  .catch((error) => {
    log.warn("Embedding worker failed to start", { error });
  });

// Export Bun server configuration with WebSocket support
export default {
  port,
  maxRequestBodySize: 26 * 1024 * 1024, // 25MB file limit + 1MB headroom (safety net for chunked encoding)
  fetch: async (request: Request, server: import("bun").Server<unknown>) => {
    // Check if this is a WebSocket upgrade request to /ws
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      // Security: Origin validation for browser-based CSWSH protection.
      //
      // Cookie-based auth (JWT httpOnly) is an *ambient credential* — the
      // browser attaches it automatically, so a rogue page at evil.com can
      // open `new WebSocket("wss://commune/ws")` and ride the victim's
      // session. The Origin header blocks this: browsers send it honestly,
      // and we reject origins not in ALLOWED_ORIGINS.
      //
      // Bearer-token auth (`Authorization: Bearer <token>`) is NOT ambient.
      // The client must explicitly place the token in the upgrade headers,
      // which the browser WebSocket API *cannot do* — so if a Bearer header
      // is present, the request is from a programmatic client (CLI, bot,
      // integration test) that chose to send the token. No CSRF risk, no
      // Origin check needed. This is the standard OAuth 2.0 / OWASP guidance:
      // "If a token is used for authentication, the token replaces the need
      // for an Origin check."
      const authHeader = request.headers.get("authorization");
      const hasBearerAuth =
        typeof authHeader === "string" && authHeader.startsWith("Bearer ");

      if (!hasBearerAuth) {
        const origin = request.headers.get("origin");
        if (!origin) {
          log.warn("WebSocket connection rejected: missing origin header");
          return new Response("Forbidden: Missing origin", { status: 403 });
        }
        if (!ALLOWED_ORIGINS.includes(origin)) {
          log.warn("WebSocket connection rejected: unauthorized origin", {
            origin,
          });
          return new Response("Forbidden: Invalid origin", { status: 403 });
        }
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
