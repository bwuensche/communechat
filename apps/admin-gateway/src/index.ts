// Commune Admin API Gateway
// Standalone admin gateway for VPN-only deployment (F055)

import { setupLogging } from "@commune/utils/logger";
await setupLogging();

import { Hono } from "hono";
import { cors } from "hono/cors";
import { honoLogger } from "@logtape/hono";
import { createLogger } from "@commune/utils/logger";
import {
  requestContextMiddleware,
  securityHeaders,
  bodyLimit,
  authGate,
  markPublic,
  createCsrfMiddleware,
  createMetrics,
  setPasswordMetricsCounters,
} from "@commune/gateway-shared";
import { apiKeyMiddleware } from "./platform/api-key-middleware";
import { ensureBootstrapAdmin } from "./platform/bootstrap";

import { authRoutes } from "./modules/auth/routes";
import { adminFeedbackRoutes } from "./modules/feedback/routes";
import adminRoutes from "./modules/admin/routes";
import { auditRoutes } from "./modules/admin/audit-routes";

const log = createLogger("admin-gateway");

// F059: Prometheus metrics (HTTP only — no WebSocket or pub/sub in admin gateway)
const {
  httpTimingMiddleware,
  metricsRoutes,
  passwordHashSaturatedTotal,
  passwordHashQueueTimeoutTotal,
} = createMetrics({
  prefix: "commune_admin",
  buildInfo: {
    version: process.env.npm_package_version || "dev",
    gitCommit: process.env.GIT_COMMIT || "dev",
  },
});

// Feed Argon2 saturation/timeout events into admin gateway metrics as well.
setPasswordMetricsCounters({
  saturated: passwordHashSaturatedTotal,
  timedOut: passwordHashQueueTimeoutTotal,
});

// Security: Parse allowed origins from environment
const ALLOWED_ORIGINS = (
  process.env.ADMIN_ALLOWED_ORIGINS || "http://localhost:5174"
)
  .split(",")
  .map((o) => o.trim());

// CSRF exempt paths (auth endpoints that need to work before CSRF cookie exists)
// Admin gateway does not accept API tokens (cmc_), so disable that CSRF exemption
const csrfMiddleware = createCsrfMiddleware({
  exemptPaths: ["/api/v1/auth/login", "/api/v1/auth/refresh"],
  exemptApiTokens: false,
});

// Build the app with chained route definitions to preserve types for hono/client RPC
const app = new Hono()
  // Middleware
  .use("*", httpTimingMiddleware)
  .use("*", honoLogger({ category: ["commune", "admin-gateway", "http"] }))
  .use("*", bodyLimit())
  .use(
    "*",
    cors({
      origin: (origin) => {
        if (!origin) return null;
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
      maxAge: 86400,
    }),
  )
  .use("*", requestContextMiddleware)
  .use("*", securityHeaders)
  .use("*", apiKeyMiddleware)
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
  // Health check (public)
  .get("/health", markPublic(), (c) => c.json({ status: "ok" }))
  // Prometheus metrics (public, VPN-restricted at Traefik level) - F059
  .route("", metricsRoutes)
  // Auth routes (login, refresh, logout, csrf-token)
  .route("/api/v1/auth", authRoutes)
  // Admin feedback routes (BEFORE general admin routes — more specific path first)
  .route("/api/v1/admin/feedback", adminFeedbackRoutes)
  // Admin routes (user mgmt, servers, stats, activity, settings)
  .route("/api/v1/admin", adminRoutes)
  // Audit routes
  .route("/api/v1/admin/audit", auditRoutes);

// Export the app type for RPC client
export type AdminAppType = typeof app;

// Bootstrap first admin from env vars (idempotent, never crashes)
await ensureBootstrapAdmin();

const port = process.env.ADMIN_PORT || 3005;

log.info("Admin Gateway starting", { port });

// Export Bun server configuration (no WebSocket needed for admin)
export default {
  port,
  fetch: app.fetch,
};
